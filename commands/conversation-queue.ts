import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureDirectory, fileError, identifier, pathKey, pendingFiles, syncDirectory, tryLock, writeAtomic } from './conversation-files.ts';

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

export async function admitMessage(root: string, event: ConversationEvent, existingHistory?: string) {
  identifier(event.conversation_id);
  identifier(event.thread_id);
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
        // A completed message has its history in place before leaving the pending directory.
        if (existingHistory && !hasPendingThread(pending, event) && !existsSync(existingHistory)) {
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

export async function drainMessages(
  root: string,
  key: QueueKey,
  processMessage: (message: QueuedMessage, path: string) => Promise<void>,
) {
  const pending = userDirectory(root, 'pending', key);
  if (!existsSync(pending)) return 0;
  const completed = userDirectory(root, 'completed', key);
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
          ensureDirectory(completed);
          renameSync(path, join(completed, name));
          syncDirectory(completed);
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
