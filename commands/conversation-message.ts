import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { publishStoredReply, type ConversationPublisher } from './conversation-answer.ts';
import { conversationDirectory, conversationQueueDirectory, identifier } from './conversation-files.ts';
import {
  admitMessage, beginConversationInference, finishConversationMessage, parseMessageReference,
  type Continuation, type ConversationEvent, type ThreadKey,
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

export function readConversationReply(answer: string | undefined): { reply?: string | null; next?: Continuation } {
  if (!answer?.trim()) return {};
  let value: unknown;
  try { value = JSON.parse(answer); } catch { return { reply: answer }; }
  if (!value || typeof value !== 'object' || !('reply' in value) || !('continuation' in value)) {
    return { reply: answer };
  }
  const { reply, continuation, context, failure_reply } = record(value);
  if (reply === null && continuation === null) return { reply: null };
  if (typeof reply !== 'string' || !reply.trim()) return {};
  if (continuation === null) return { reply };
  if (typeof continuation !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(continuation) ||
      (context !== undefined && (!context || typeof context !== 'object' ||
        Array.isArray(context) || Buffer.byteLength(JSON.stringify(context)) > 8192))) {
    return {};
  }
  const failureReply = typeof failure_reply === 'string' && failure_reply.trim() && failure_reply.length <= 2000
    ? failure_reply
    : 'I could not confirm the outcome of this request.';
  const next: Continuation = { point: continuation, failureReply };
  if (context !== undefined) next.context = context as Record<string, unknown>;
  return { reply, next };
}

async function wakeNextMessage(queue: ThreadKey) {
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
    const { reply, next } = readConversationReply(answer);
    const result = await finishConversationMessage(conversationQueueDirectory, reference, attempt, reply,
      (message, path) => publishStoredReply(message, path, {
        historyDirectory: conversationDirectory,
        botUserId, botToken: requiredEnv('CONVERSATION_BOT_TOKEN'),
        providerUrl: requiredEnv('CONVERSATION_PROVIDER_URL').replace(/\/$/, ''),
      }, adapter.publishConversationReply), next);
    const started = 'thread' in result && await wakeNextMessage(result.thread);
    return { status: result.status, started };
  }

  if (operation === 'begin-inference' || operation === 'begin-continuation') {
    const { reference, attempt } = readConversationWork(input, provider);
    const inference = await beginConversationInference(conversationQueueDirectory, reference, attempt);
    return inference ? { status: 'started', ...inference } : { status: 'skipped' };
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
