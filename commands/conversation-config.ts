import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { PROJECT_ROOT } from '../src/config/keys.ts';

export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new Error('Invalid conversation identifier.');
  return value;
}

export function conversationConfig(root: string, env: NodeJS.ProcessEnv) {
  const bridgeHost = env.BRIDGE_HOST || '127.0.0.1';
  const loopback = bridgeHost === '0.0.0.0' ? '127.0.0.1' : bridgeHost === '::' ? '::1' : bridgeHost;
  const address = loopback.includes(':') ? `[${loopback}]` : loopback;
  const webhookKey = Buffer.from(env.SECRET_CONVERSATION_WEBHOOK_KEY ?? '', 'base64').toString('utf8');
  const kestraUrl = (env.KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  const config = {
    provider: identifier(env.CONVERSATION_PROVIDER),
    stateDirectory: join(root, '.local', 'conversation'),
    historyDirectory: join(root, 'memory', 'conversations'),
    workspaceId: env.CONVERSATION_WORKSPACE_ID || 'local',
    channelId: env.CONVERSATION_CHANNEL_ID || '',
    webhookToken: env.CONVERSATION_WEBHOOK_TOKEN || '',
    botUserId: env.CONVERSATION_BOT_USER_ID || '',
    botToken: env.CONVERSATION_BOT_TOKEN || '',
    providerUrl: (env.CONVERSATION_PROVIDER_URL || '').replace(/\/$/, ''),
    kestraWebhook: `${kestraUrl}/api/v1/main/executions/webhook/agent-workflows/conversation/${encodeURIComponent(webhookKey)}`,
    modelUrl: `http://${address}:${env.BRIDGE_PORT || '8787'}/`,
    bridgeToken: Buffer.from(env.SECRET_BRIDGE_TOKEN ?? '', 'base64').toString('utf8'),
  };
  if (![webhookKey, config.channelId, config.webhookToken, config.botUserId, config.botToken, config.providerUrl, config.bridgeToken].every(Boolean)) {
    throw new Error('Configure the conversation credentials in .env.');
  }
  return config;
}

export async function loadConversationEnvironment() {
  return { ...parseEnv(await readFile(join(PROJECT_ROOT, '.env'), 'utf8')), ...process.env };
}

export async function loadConversationConfig() {
  return conversationConfig(PROJECT_ROOT, await loadConversationEnvironment());
}

export type ConversationConfig = ReturnType<typeof conversationConfig>;

export type ConversationAdapterConfig = Pick<ConversationConfig, 'webhookToken' | 'workspaceId' | 'channelId' | 'botUserId'>;

export type ConversationEvent = {
  platform: string;
  workspace_id: string;
  conversation_id: string;
  thread_id: string;
  user_id: string;
  event_id: string;
  text: string;
};
