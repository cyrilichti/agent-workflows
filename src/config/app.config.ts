import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { DEFAULT_TIMEOUT_MS, PROJECT_ROOT } from './keys.ts';
import type { AppConfig } from '../types/app-config.types.ts';

const env = { ...parseEnv(readFileSync('.env', 'utf8')), ...process.env };
const conversationKey = Buffer.from(env.SECRET_CONVERSATION_WEBHOOK_KEY ?? '', 'base64').toString('utf8');

export const appConfig = {
  providerName: env.AI_PROVIDER || 'codex',
  model: env.AI_MODEL || undefined,
  providerOptions: {
    model: env.AI_MODEL || undefined,
    workspace: env.CODEX_WORKSPACE_ID,
    executable: env.CODEX_BIN || 'codex',
    environment: { ...process.env },
    directory: env.CODEX_WORKING_DIRECTORY || PROJECT_ROOT,
  },
  http: {
    host: env.BRIDGE_HOST || '127.0.0.1',
    port: Number(env.BRIDGE_PORT || 8787),
    token: Buffer.from(env.SECRET_BRIDGE_TOKEN ?? '', 'base64').toString('utf8'),
  },
  execution: {
    enabled: env.INFERENCE_ENABLED === 'true',
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  },
  conversation: env.ROCKETCHAT_WEBHOOK_TOKEN && conversationKey && env.ROCKETCHAT_ROOM_ID && env.ROCKETCHAT_AGENT_ID && env.ROCKETCHAT_AGENT_TOKEN ? {
    webhookToken: env.ROCKETCHAT_WEBHOOK_TOKEN,
    kestraWebhook: `${(env.KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')}/api/v1/main/executions/webhook/agent-workflows/conversation/${encodeURIComponent(conversationKey)}`,
    workspaceId: env.ROCKETCHAT_WORKSPACE_ID || 'local',
    roomId: env.ROCKETCHAT_ROOM_ID,
    agentId: env.ROCKETCHAT_AGENT_ID,
    agentToken: env.ROCKETCHAT_AGENT_TOKEN,
    rocketUrl: (env.ROCKETCHAT_URL || 'http://127.0.0.1:3100').replace(/\/$/, ''),
    stateDirectory: env.CONVERSATION_STATE_DIR || `${PROJECT_ROOT}/.local/conversation`,
  } : undefined,
  langfuse: {
    url: env.LANGFUSE_URL || 'http://localhost:3001',
    publicUrl: env.LANGFUSE_PUBLIC_URL || 'http://localhost:3001',
    projectId: env.LANGFUSE_PROJECT_ID || 'agent-workflows',
    environment: env.DEPLOYMENT_ENVIRONMENT?.trim() || undefined,
    publicKey: env.LANGFUSE_PUBLIC_KEY ?? '',
    secretKey: env.LANGFUSE_SECRET_KEY ?? '',
  },
} as const satisfies AppConfig;
