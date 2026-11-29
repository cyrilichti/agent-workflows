import { answerMessage, type ConversationPublisher } from './conversation-answer.ts';
import { admitMessage, drainMessages } from './conversation-queue.ts';
import { identifier, loadConversationConfig, type ConversationAdapterConfig, type ConversationEvent } from './conversation-config.ts';
import { wakeConversationQueue, type QueueKey } from './resume-conversation-messages.ts';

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
    const config = await loadConversationConfig();
    const [operation, raw] = process.argv.slice(2);
    const input = record(JSON.parse(raw ?? 'null'));
    const adapter: {
      normalizeConversationEvent: (input: Record<string, unknown>, config: ConversationAdapterConfig) => ConversationEvent | undefined;
      publishConversationReply: ConversationPublisher;
    } = await import(new URL(`../providers/${config.provider}/conversation.ts`, import.meta.url).href);
    if (operation === 'receive') {
      const event = adapter.normalizeConversationEvent(input, config);
      if (!event) process.stdout.write('{"status":"ignored"}\n');
      else {
        const status = await admitMessage(config.stateDirectory, event);
        const { platform, workspace_id, user_id } = event;
        const started = status !== 'completed' && await wakeConversationQueue(config.kestraWebhook, { platform, workspace_id, user_id });
        process.stdout.write(JSON.stringify({ status, started }) + '\n');
      }
    } else if (operation === 'process') {
      const key = readQueueKey(input, config);
      const processed = await drainMessages(config.stateDirectory, key, (message, path) =>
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
