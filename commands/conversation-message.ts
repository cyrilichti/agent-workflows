import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { answerMessage, historyPath, type ConversationPublisher } from './conversation-answer.ts';
import { conversationDirectory, conversationQueueDirectory, identifier } from './conversation-files.ts';
import { admitMessage, drainMessages, type ConversationEvent, type QueueKey } from './conversation-queue.ts';
import { processingWebhook, wakeConversationQueue } from './resume-conversation-messages.ts';

export type ConversationAdapterConfig = {
  webhookToken: string; workspaceId: string; channelId: string; botUserId: string; botMention: string;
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

export function readQueueKey(input: unknown, config: { provider: string; workspaceId: string }): QueueKey {
  const payload = record(input);
  if (payload.platform !== config.provider || payload.workspace_id !== config.workspaceId) {
    throw new Error('Invalid conversation queue scope.');
  }
  return { platform: config.provider, workspace_id: config.workspaceId, user_id: identifier(payload.user_id) };
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const provider = identifier(process.env.CONVERSATION_PROVIDER);
    const workspaceId = process.env.CONVERSATION_WORKSPACE_ID || 'local';
    const [operation, raw] = process.argv.slice(2);
    const input = record(JSON.parse(raw ?? 'null'));
    const adapter: {
      normalizeConversationEvent: (input: Record<string, unknown>, config: ConversationAdapterConfig) =>
        { event: ConversationEvent; requiresExistingThread: boolean } | undefined;
      publishConversationReply: ConversationPublisher;
    } = await import(new URL(`../providers/${provider}/conversation.ts`, import.meta.url).href);
    const botUserId = requiredEnv('CONVERSATION_BOT_USER_ID');
    if (operation === 'receive') {
      const webhook = processingWebhook(process.env.KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000',
        requiredEnv('SECRET_CONVERSATION_WEBHOOK_KEY'));
      const incoming = adapter.normalizeConversationEvent(input, {
        workspaceId, botUserId, channelId: requiredEnv('CONVERSATION_CHANNEL_ID'),
        botMention: process.env.CONVERSATION_BOT_MENTION || '',
        webhookToken: requiredEnv('CONVERSATION_WEBHOOK_TOKEN'),
      });
      if (!incoming) process.stdout.write('{"status":"ignored"}\n');
      else {
        const { event, requiresExistingThread } = incoming;
        const history = requiresExistingThread ? historyPath(conversationDirectory, event) : undefined;
        const status = await admitMessage(conversationQueueDirectory, event, history);
        const { platform, workspace_id, user_id } = event;
        const started = (status === 'queued' || status === 'pending') && await wakeConversationQueue(webhook, { platform, workspace_id, user_id });
        process.stdout.write(JSON.stringify({ status, started }) + '\n');
      }
    } else if (operation === 'process') {
      const key = readQueueKey(input, { provider, workspaceId });
      const host = process.env.BRIDGE_HOST || '127.0.0.1';
      const loopback = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
      const address = loopback.includes(':') ? '[' + loopback + ']' : loopback;
      const config = {
        historyDirectory: conversationDirectory,
        modelUrl: `http://${address}:${process.env.BRIDGE_PORT || '8787'}/`,
        bridgeToken: Buffer.from(requiredEnv('SECRET_BRIDGE_TOKEN'), 'base64').toString('utf8'),
        botUserId, botToken: requiredEnv('CONVERSATION_BOT_TOKEN'),
        providerUrl: requiredEnv('CONVERSATION_PROVIDER_URL').replace(/\/$/, ''),
      };
      const processed = await drainMessages(conversationQueueDirectory, key, (message, path) =>
        answerMessage(message, path, config, adapter.publishConversationReply));
      process.stdout.write(JSON.stringify({ processed }) + '\n');
    } else {
      throw new Error('Invalid conversation command.');
    }
  } catch {
    process.stderr.write('The conversation command failed. Check webhook access and the local conversation configuration.\n');
    process.exitCode = 1;
  }
}
