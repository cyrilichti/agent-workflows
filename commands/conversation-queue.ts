import { existsSync, globSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureDirectory, fileError, hasEventMarker, historyPath, identifier, pathKey, pendingFiles, readHistory, syncDirectory, tryLock, writeAtomic } from './conversation-files.ts';

export type QueueKey = { platform: string; workspace_id: string; user_id: string };
export type ConversationEvent = QueueKey & {
  conversation_id: string;
  thread_id: string;
  event_id: string;
  text: string;
};

export type QueuedMessage = {
  sequence: number;
  event: ConversationEvent;
  answer?: string;
  attempted?: boolean;
  published?: boolean;
};

export function userDirectory(root: string, kind: 'pending' | 'completed', key: QueueKey) {
  return join(root, kind, identifier(key.platform), pathKey(key.workspace_id), pathKey(key.user_id));
}

function hasPendingThread(directory: string, event: ConversationEvent) {
  return pendingFiles(directory).some(name => {
    try {
      const { event: queued } = JSON.parse(readFileSync(join(directory, name), 'utf8')) as QueuedMessage;
      return queued.conversation_id === event.conversation_id && queued.thread_id === event.thread_id;
    } catch (error) {
      if (fileError(error, 'ENOENT')) return false;
      throw error;
    }
  });
}

export async function admitMessage(root: string, historyDirectory: string, event: ConversationEvent, requiresExistingThread = false) {
  const history = historyPath(historyDirectory, event);
  const name = pathKey(event.event_id) + '.json';
  if (!event.text.trim()) throw new Error('Empty conversation message.');

  const pending = userDirectory(root, 'pending', event);
  const completed = userDirectory(root, 'completed', event);
  ensureDirectory(pending);
  const deadline = performance.now() + 5000;
  while (true) {
    const release = tryLock(pending, 'admission');
    if (release) {
      try {
        if (existsSync(join(pending, name))) return 'pending';
        if (existsSync(join(completed, name))) return 'completed';
        if (hasEventMarker(readHistory(history), event.event_id)) return 'completed';
        // Check for a pending opener before rechecking history, since it may
        // finish processing while the pending files are being scanned.
        if (requiresExistingThread && !existsSync(history) && !hasPendingThread(pending, event) && !existsSync(history)) {
          return 'ignored';
        }

        const counter = join(pending, 'sequence');
        const sequence = (existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0) + 1;
        if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid conversation sequence.');
        writeAtomic(counter, String(sequence));
        writeAtomic(join(pending, name), JSON.stringify({ sequence, event }));
        return 'queued';
      } finally {
        release();
      }
    }
    if (performance.now() >= deadline) throw new Error('Conversation admission is busy.');
    await delay(50);
  }
}

export function cleanCompletedMessages(root: string, historyDirectory: string) {
  const completed = join(root, 'completed');
  for (const name of globSync('*/*/*/*.json', { cwd: completed })) {
    const path = join(completed, name);
    try {
      const { event, published } = JSON.parse(readFileSync(path, 'utf8')) as QueuedMessage;
      if (published !== true || !event || !hasEventMarker(readHistory(historyPath(historyDirectory, event)), event.event_id)) continue;
      rmSync(path, { force: true });
    } catch (error) {
      if (error instanceof SyntaxError || fileError(error, 'ENOENT')) continue;
      throw error;
    }
  }
}

export async function drainMessages(
  root: string,
  key: QueueKey,
  processMessage: (message: QueuedMessage, path: string) => Promise<void>,
) {
  const pending = userDirectory(root, 'pending', key);
  if (!existsSync(pending)) return 0;
  let count = 0;
  do {
    const release = tryLock(pending, 'processing');
    if (!release) return count;
    try {
      while (true) {
        const batch = pendingFiles(pending).map(name => ({
          name,
          message: JSON.parse(readFileSync(join(pending, name), 'utf8')) as QueuedMessage,
        }));
        if (!batch.length) break;
        batch.sort((a, b) => a.message.sequence - b.message.sequence);
        for (const { name, message } of batch) {
          const path = join(pending, name);
          await processMessage(message, path);
          unlinkSync(path);
          syncDirectory(pending);
          count++;
        }
      }
    } finally {
      release();
    }
  } while (pendingFiles(pending).length);
  return count;
}
