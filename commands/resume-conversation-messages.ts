import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { conversationDirectory, conversationQueueDirectory, pathKey } from './conversation-files.ts';
import { cleanCompletedMessages, type QueueKey } from './conversation-queue.ts';
import { PROJECT_ROOT } from '../src/config/keys.ts';

type RecoveryConfig = { provider: string; queueDirectory: string; workspaceId: string; kestraWebhook: string };

export function processingWebhook(baseUrl: string, encodedKey: string) {
  const key = Buffer.from(encodedKey, 'base64').toString('utf8');
  if (!key) throw new Error('Missing conversation webhook key.');
  return baseUrl.replace(/\/$/, '') + '/api/v1/main/executions/webhook/agent-workflows/conversation/' + encodeURIComponent(key);
}

export async function wakeConversationQueue(url: string, key: QueueKey, fetchImpl = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(key),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function list(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function resumeConversationMessages(config: RecoveryConfig, fetchImpl = fetch) {
  const { provider, queueDirectory, workspaceId, kestraWebhook } = config;
  if (![provider, workspaceId].every(id => /^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error('Invalid conversation configuration.');
  const root = join(queueDirectory, 'pending', provider, pathKey(workspaceId));
  let resumed = 0;
  let failed = 0;
  for (const queue of await list(root)) {
    if (!queue.isDirectory()) continue;
    const userId = queue.name.slice(0, -33);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId) || pathKey(userId) !== queue.name) continue;
    if (!(await list(join(root, queue.name))).some(file => file.isFile() && file.name.endsWith('.json'))) continue;

    const key = { platform: provider, workspace_id: workspaceId, user_id: userId };
    if (await wakeConversationQueue(kestraWebhook, key, fetchImpl)) resumed++;
    else failed++;
  }
  return { resumed, failed };
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const { CONVERSATION_PROVIDER, CONVERSATION_WORKSPACE_ID, KESTRA_CONVERSATION_URL, SECRET_CONVERSATION_WEBHOOK_KEY } = process.env;
    const result = SECRET_CONVERSATION_WEBHOOK_KEY
      ? await resumeConversationMessages({
        provider: CONVERSATION_PROVIDER ?? '',
        workspaceId: CONVERSATION_WORKSPACE_ID || 'local',
        queueDirectory: conversationQueueDirectory,
        kestraWebhook: processingWebhook(KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000', SECRET_CONVERSATION_WEBHOOK_KEY),
      })
      : { resumed: 0, failed: 0 };
    cleanCompletedMessages(conversationQueueDirectory, conversationDirectory);
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.failed) process.exitCode = 1;
  } catch {
    process.stderr.write('Could not resume pending conversations. Check the bridge configuration and state directory.\n');
    process.exitCode = 1;
  }
}
