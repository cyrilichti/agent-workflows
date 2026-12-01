import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { publishStoredReply, type ConversationPublisher } from './conversation-answer.ts';
import { conversationDirectory, conversationQueueDirectory, identifier } from './conversation-files.ts';
import {
  admitMessage, claimConversationMessage, finishConversationMessage, nextConversationMessage, parseMessageReference,
  readPendingMessage, type ConversationEvent, type QueueKey,
} from './conversation-queue.ts';
import { processingWebhook, wakeConversationQueue } from './resume-conversation-messages.ts';

export type ConversationAdapterConfig = {
  webhookToken: string; botUserId: string; botMention: string;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('Missing conversation setting ' + name);
  return value;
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
  const reference = nextConversationMessage(conversationQueueDirectory, queue);
  if (!reference) return false;
  const webhook = processingWebhook(process.env.KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000',
    requiredEnv('SECRET_CONVERSATION_WEBHOOK_KEY'));
  return wakeConversationQueue(webhook, reference);
}

function claim(input: unknown, provider: string) {
  const { reference, attempt } = readConversationWork(input, provider);
  const status = claimConversationMessage(conversationQueueDirectory, reference, attempt);
  if (status !== 'infer') return { status };

  const pending = readPendingMessage(conversationQueueDirectory, reference);
  if (!pending) return { status: 'skipped' };
  const { platform, conversation_id, thread_id, user_id } = pending.message.event;
  const sessionId = createHash('sha256')
    .update(JSON.stringify([platform, conversation_id, thread_id, user_id])).digest('hex');
  return { status, platform, session_id: sessionId, project_directory: PROJECT_ROOT };
}

async function run(operation: string | undefined, input: Record<string, unknown>, provider: string) {
  if (operation === 'claim') return claim(input, provider);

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
        botUserId, botToken: requiredEnv('CONVERSATION_BOT_TOKEN'),
        providerUrl: requiredEnv('CONVERSATION_PROVIDER_URL').replace(/\/$/, ''),
      }, adapter.publishConversationReply));
    const started = status === 'published' && await wakeNextMessage(reference);
    return { status, started };
  }

  throw new Error('Invalid conversation command.');
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const provider = identifier(process.env.CONVERSATION_PROVIDER);
    const [operation, raw] = process.argv.slice(2);
    const result = await run(operation, record(JSON.parse(raw ?? 'null')), provider);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stderr.write('The conversation command failed. Check webhook access and the local conversation configuration.\n');
    process.exitCode = 1;
  }
}
