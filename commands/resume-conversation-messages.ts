import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConversationConfig, type conversationConfig } from './conversation-config.ts';

type RecoveryConfig = Pick<ReturnType<typeof conversationConfig>, 'provider' | 'stateDirectory' | 'workspaceId' | 'kestraWebhook'>;
export type QueueKey = { platform: string; workspace_id: string; user_id: string };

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

function pathKey(id: string): string {
  return id + '-' + createHash('sha256').update(id, 'ascii').digest('hex').slice(0, 32);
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
  const { provider, stateDirectory, workspaceId, kestraWebhook } = config;
  if (![provider, workspaceId].every(id => /^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error('Invalid conversation configuration.');
  const root = join(stateDirectory, 'pending', provider, pathKey(workspaceId));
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
    const result = await resumeConversationMessages(await loadConversationConfig());
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.failed) process.exitCode = 1;
  } catch {
    process.stderr.write('Could not resume pending conversations. Check the bridge configuration and state directory.\n');
    process.exitCode = 1;
  }
}
