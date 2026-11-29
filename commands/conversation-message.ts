import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { identifier, loadConversationConfig, type ConversationAdapterConfig, type ConversationEvent } from './conversation-config.ts';
import { wakeConversationQueue, type QueueKey } from './resume-conversation-messages.ts';

const worker = fileURLToPath(new URL('./conversation_worker.py', import.meta.url));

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

function runWorker(operation: 'admit' | 'drain', directory: string, input: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-B', worker, directory, operation], (error, stdout) => {
      if (error) reject(new Error('Conversation file operation failed.'));
      else resolve(stdout.trim());
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(JSON.stringify(input));
  });
}

if (import.meta.main) {
  try {
    const config = await loadConversationConfig();
    const [operation, raw] = process.argv.slice(2);
    const input = record(JSON.parse(raw ?? 'null'));
    if (operation === 'receive') {
      const adapter: { normalizeConversationEvent: (input: Record<string, unknown>, config: ConversationAdapterConfig) => ConversationEvent | undefined } =
        await import(new URL(`../providers/${config.provider}/conversation.ts`, import.meta.url).href);
      const event = adapter.normalizeConversationEvent(input, config);
      if (!event) process.stdout.write('{"status":"ignored"}\n');
      else {
        const status = await runWorker('admit', config.stateDirectory, event);
        const { platform, workspace_id, user_id } = event;
        const started = status !== 'completed' && await wakeConversationQueue(config.kestraWebhook, { platform, workspace_id, user_id });
        process.stdout.write(JSON.stringify({ status, started }) + '\n');
      }
    } else if (operation === 'process') {
      const key = readQueueKey(input, config);
      const result = await runWorker('drain', config.stateDirectory, { ...config, key });
      process.stdout.write(JSON.stringify({ processed: Number(result) }) + '\n');
    } else {
      throw new Error('Invalid conversation command.');
    }
  } catch {
    process.stderr.write('The conversation command failed. Check webhook access and the local conversation configuration.\n');
    process.exitCode = 1;
  }
}
