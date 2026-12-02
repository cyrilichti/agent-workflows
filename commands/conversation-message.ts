import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { conversationReplyId, publishStoredReply, type ConversationPublisher } from './conversation-answer.ts';
import { conversationDirectory, conversationQueueDirectory, identifier } from './conversation-files.ts';
import {
  admitMessage, finishConversationMessage, parseMessageReference, updateClaimedMessage, type ConversationEvent, type QueueKey,
} from './conversation-queue.ts';
import { processingWebhook, wakeNextConversationMessage } from './resume-conversation-messages.ts';

export type ConversationAdapterConfig = {
  webhookToken: string; botUserId: string; botMention: string;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('Missing conversation setting ' + name);
  return value;
}

function conversationReplyConfig() {
  return {
    botUserId: requiredEnv('CONVERSATION_BOT_USER_ID'),
    botToken: requiredEnv('CONVERSATION_BOT_TOKEN'),
    providerUrl: requiredEnv('CONVERSATION_PROVIDER_URL').replace(/\/$/, ''),
  };
}

function record(input: unknown): Record<string, unknown> {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('Invalid conversation event.');
  return input as Record<string, unknown>;
}

export function readConversationWork(input: unknown, provider: string) {
  const { message_ref, attempt, answer } = record(input);
  if (typeof message_ref !== 'string') throw new Error('Expected a conversation message reference.');
  const reference = parseMessageReference(message_ref);
  if (reference.platform !== provider) throw new Error('Invalid conversation queue scope.');
  if (answer != null && typeof answer !== 'string') throw new Error('Invalid conversation answer.');
  return { reference, attempt: identifier(attempt), answer: answer ?? undefined };
}

async function wakeNextMessage(queue: QueueKey) {
  const webhook = processingWebhook(process.env.KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000',
    requiredEnv('SECRET_CONVERSATION_WEBHOOK_KEY'));
  return await wakeNextConversationMessage(webhook, conversationQueueDirectory, queue) === 'started';
}

async function run(operation: string | undefined, input: Record<string, unknown>, provider: string) {
  const adapter: {
    normalizeConversationEvent: (input: Record<string, unknown>, config: ConversationAdapterConfig) =>
      { event: ConversationEvent; requiresExistingThread: boolean } | undefined;
    publishConversationReply: ConversationPublisher;
  } = await import(new URL(`../providers/${provider}/conversation.ts`, import.meta.url).href);
  const botUserId = requiredEnv('CONVERSATION_BOT_USER_ID');

  if (operation === 'receive') {
    const incoming = adapter.normalizeConversationEvent(input, {
      botUserId,
      botMention: process.env.CONVERSATION_BOT_MENTION || '',
      webhookToken: requiredEnv('CONVERSATION_WEBHOOK_TOKEN'),
    });
    if (!incoming) return { status: 'ignored' };
    const { event, requiresExistingThread } = incoming;
    const status = await admitMessage(conversationQueueDirectory, conversationDirectory, event, requiresExistingThread);
    const started = (status === 'queued' || status === 'pending') && await wakeNextMessage(event);
    return { status, started };
  }

  if (operation === 'publish') {
    const { reference, attempt, answer } = readConversationWork(input, provider);
    const status = await finishConversationMessage(conversationQueueDirectory, reference, attempt, answer,
      (message, path) => publishStoredReply(message, path, {
        historyDirectory: conversationDirectory,
        ...conversationReplyConfig(),
      }, adapter.publishConversationReply));
    const started = status === 'published' && await wakeNextMessage(reference);
    return { status, started };
  }

  if (operation === 'reserve' || operation === 'progress') {
    const { reference, attempt, answer } = readConversationWork(input, provider);
    if (!answer?.trim()) throw new Error('Expected a conversation reply.');
    return await updateClaimedMessage(conversationQueueDirectory, reference, attempt, async (message, save) => {
      if (operation === 'reserve') {
        if (message.execution) return { status: 'skipped' };
        message.execution = { interrupted: answer.trim() };
        // Keep ownership until the 55-minute inference and its publication can finish.
        message.claim!.expiresAt = Date.now() + 3_720_000;
        save();
        return { status: 'reserved' };
      }
      if (!message.execution || message.execution.progressAttempted) return { status: 'skipped' };
      message.execution.progressAttempted = true;
      save();
      await adapter.publishConversationReply(message.event, answer.trim(),
        conversationReplyId(message.event, 'progress'), conversationReplyConfig(), false);
      return { status: 'published' };
    }) ?? { status: 'skipped' };
  }

  throw new Error('Invalid conversation command.');
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const provider = identifier(process.env.CONVERSATION_PROVIDER);
    const [operation, raw] = process.argv.slice(2);
    const result = await run(operation, record(JSON.parse(raw ?? readFileSync(0, 'utf8'))), provider);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stderr.write('The conversation command failed. Check webhook access and the local conversation configuration.\n');
    process.exitCode = 1;
  }
}
