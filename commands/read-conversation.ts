import { conversationDirectory, conversationQueueDirectory, eventMarker, historyPath, hotfixStatePath, readHistory } from './conversation-files.ts';
import { parseMessageReference, readPendingMessage, type HotfixCheckpoint } from './conversation-queue.ts';

const CONTEXT_BYTES = 32 * 1024;

export function readConversation(queue: string, historyDirectory: string, reference: string, budget = CONTEXT_BYTES) {
  const pending = readPendingMessage(queue, parseMessageReference(reference));
  if (!pending) return { status: 'not_found' as const };

  const { event } = pending.message;
  const { text } = event;
  const saved = readHistory(hotfixStatePath(historyDirectory, event));
  const checkpoint = saved ? JSON.parse(saved) as HotfixCheckpoint | null : null;
  const input = { status: 'ready' as const, text, history: '', ...(checkpoint ? { hotfix_checkpoint: checkpoint } : {}) };
  const measure = (value: string) => Buffer.byteLength(JSON.stringify(value)) - 2;
  let remaining = budget - Buffer.byteLength(JSON.stringify(input));
  if (remaining < 0) return { status: 'message_too_long' as const };

  const history = readHistory(historyPath(historyDirectory, event));
  const boundaries = [...history.matchAll(/^<!-- event:[A-Za-z0-9_-]+ -->$/gm)];
  const current = boundaries.findIndex(marker => marker[0] === eventMarker(event.event_id));
  let end = current === -1 ? history.length : boundaries[current]!.index;
  const before = current === -1 ? boundaries : boundaries.slice(0, current);
  for (const start of [0, ...before.map(marker => marker.index)].reverse()) {
    const turn = history.slice(start, end);
    remaining -= measure(turn);
    if (remaining < 0) break;
    end = start;
    input.history = turn + input.history;
  }
  return input;
}

if (import.meta.main) {
  try {
    const [reference] = process.argv.slice(2);
    if (!reference || process.argv.length !== 3) throw new Error('Expected one conversation message reference.');
    const input = readConversation(conversationQueueDirectory, conversationDirectory, reference);
    process.stdout.write(JSON.stringify(input) + '\n');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not read the conversation.');
    process.exitCode = 1;
  }
}
