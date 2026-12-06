import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { conversationQueueDirectory, identifier, pathKey } from './conversation-files.ts';
import { claimNextConversationMessage, messageReference, pendingConversationThreads, type ThreadKey } from './conversation-queue.ts';
import { PROJECT_ROOT } from '../src/config/keys.ts';

type RecoveryConfig = { provider: string; queueDirectory: string; kestraWebhook: string };

export function processingWebhook(baseUrl: string, encodedKey: string) {
  const key = Buffer.from(encodedKey, 'base64').toString('utf8');
  if (!key) throw new Error('Missing conversation webhook key.');
  return baseUrl.replace(/\/$/, '') + '/api/v1/main/executions/webhook/agent-workflows/conversation/' + encodeURIComponent(key);
}

export async function wakeNextConversationMessage(url: string, queue: string, key: ThreadKey, fetchImpl = fetch) {
  const claim = claimNextConversationMessage(queue, key);
  if (!claim) return 'skipped';

  const { event, attempt, needsInference, continuation } = claim;
  const { platform, conversation_id, thread_id, user_id } = event;
  const sessionId = createHash('sha256')
    .update(JSON.stringify([platform, conversation_id, thread_id, user_id])).digest('hex');
  try {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message_ref: messageReference(event), attempt, needs_inference: needsInference,
        platform, session_id: sessionId, continuation,
      }),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    await response.body?.cancel();
    return response.ok ? 'started' : 'failed';
  } catch {
    // The webhook may already have started. Keep the claim until it expires.
    return 'failed';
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
  const { provider, queueDirectory, kestraWebhook } = config;
  const root = join(queueDirectory, 'pending', identifier(provider));
  let resumed = 0;
  let failed = 0;
  for (const queue of await list(root)) {
    if (!queue.isDirectory()) continue;
    const userId = queue.name.slice(0, -33);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId) || pathKey(userId) !== queue.name) continue;
    let threads: ThreadKey[];
    try {
      threads = pendingConversationThreads(queueDirectory, { platform: provider, user_id: userId });
    } catch {
      failed++;
      continue;
    }
    for (const thread of threads) {
      try {
        const status = await wakeNextConversationMessage(kestraWebhook, queueDirectory, thread, fetchImpl);
        if (status === 'started') resumed++;
        else if (status === 'failed') failed++;
      } catch {
        failed++;
      }
    }
  }
  return { resumed, failed };
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const { CONVERSATION_PROVIDER, KESTRA_CONVERSATION_URL, SECRET_CONVERSATION_WEBHOOK_KEY } = process.env;
    const result = SECRET_CONVERSATION_WEBHOOK_KEY
      ? await resumeConversationMessages({
        provider: CONVERSATION_PROVIDER ?? '',
        queueDirectory: conversationQueueDirectory,
        kestraWebhook: processingWebhook(KESTRA_CONVERSATION_URL || 'http://127.0.0.1:3000', SECRET_CONVERSATION_WEBHOOK_KEY),
      })
      : { resumed: 0, failed: 0 };
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.failed) process.exitCode = 1;
  } catch {
    process.stderr.write('Could not resume pending conversations. Check the bridge configuration and state directory.\n');
    process.exitCode = 1;
  }
}
