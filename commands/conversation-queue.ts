import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureDirectory, fileError, hasEventMarker, historyPath, identifier, pathKey, pendingFiles, readHistory, syncDirectory, tryLock, writeAtomic } from './conversation-files.ts';

export type QueueKey = { platform: string; user_id: string };
export type MessageReference = QueueKey & { event_id: string };
export type ConversationEvent = MessageReference & {
  conversation_id: string;
  thread_id: string;
  text: string;
};

export type QueuedMessage = {
  sequence: number;
  event: ConversationEvent;
  answer?: string;
  attempted?: boolean;
  claim?: { attempt: string; expiresAt: number };
};

export function pendingUserDirectory(root: string, key: QueueKey) {
  return join(root, 'pending', identifier(key.platform), pathKey(key.user_id));
}

export function messageReference({ platform, user_id, event_id }: MessageReference) {
  return [platform, user_id, event_id].map(identifier).join(':');
}

export function parseMessageReference(reference: string): MessageReference {
  const parts = reference.split(':');
  if (parts.length !== 3) throw new Error('Invalid conversation message reference.');
  const [platform, user_id, event_id] = parts.map(identifier);
  return { platform: platform!, user_id: user_id!, event_id: event_id! };
}

function readPendingFile(path: string): QueuedMessage | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as QueuedMessage;
  } catch (error) {
    if (fileError(error, 'ENOENT')) return;
    throw error;
  }
}

export function readPendingMessage(root: string, reference: MessageReference) {
  const path = join(pendingUserDirectory(root, reference), pathKey(reference.event_id) + '.json');
  const message = readPendingFile(path);
  if (!message) return;
  if (messageReference(message.event) !== messageReference(reference)) {
    throw new Error('Conversation message does not match the queue reference.');
  }
  return { path, message };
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

  const pending = pendingUserDirectory(root, event);
  ensureDirectory(pending);
  const deadline = performance.now() + 5000;
  while (true) {
    const release = tryLock(pending, 'admission');
    if (release) {
      try {
        if (existsSync(join(pending, name))) return 'pending';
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

export async function drainMessages(
  root: string,
  key: QueueKey,
  processMessage: (message: QueuedMessage, path: string) => Promise<void>,
) {
  const pending = pendingUserDirectory(root, key);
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

const CLAIM_DURATION_MS = 180_000;

async function waitForProcessingLock(directory: string) {
  const deadline = performance.now() + 5000;
  while (true) {
    const release = tryLock(directory, 'processing');
    if (release) return release;
    if (performance.now() >= deadline) return;
    await delay(50);
  }
}

function pendingHead(root: string, key: QueueKey) {
  const directory = pendingUserDirectory(root, key);
  let head: { path: string; message: QueuedMessage } | undefined;
  for (const name of pendingFiles(directory)) {
    const path = join(directory, name);
    const message = readPendingFile(path);
    if (message && (!head || message.sequence < head.message.sequence)) head = { path, message };
  }
  return head;
}

export function nextConversationMessage(root: string, key: QueueKey, now = Date.now()) {
  const head = pendingHead(root, key)?.message;
  if (head && (!head.claim || head.claim.expiresAt <= now)) return messageReference(head.event);
}

export function claimConversationMessage(root: string, reference: MessageReference, attempt: string, now = Date.now()) {
  const directory = pendingUserDirectory(root, reference);
  if (!existsSync(directory)) return 'skipped';
  const release = tryLock(directory, 'processing');
  if (!release) return 'skipped';
  try {
    const head = pendingHead(root, reference);
    if (!head || messageReference(head.message.event) !== messageReference(reference)) return 'skipped';
    const { message, path } = head;
    if (message.claim && message.claim.expiresAt > now) {
      if (message.claim.attempt !== attempt) return 'skipped';
    } else {
      message.claim = { attempt, expiresAt: now + CLAIM_DURATION_MS };
      writeAtomic(path, JSON.stringify(message));
    }
    return message.answer === undefined ? 'infer' : 'publish';
  } finally {
    release();
  }
}

export async function finishConversationMessage(
  root: string,
  reference: MessageReference,
  attempt: string,
  answer: string | undefined,
  publish: (message: QueuedMessage, path: string) => Promise<void>,
) {
  const directory = pendingUserDirectory(root, reference);
  if (!existsSync(directory)) return 'skipped';
  const release = await waitForProcessingLock(directory);
  if (!release) throw new Error('Conversation publication is busy.');
  try {
    const pending = readPendingMessage(root, reference);
    if (!pending || pending.message.claim?.attempt !== attempt) return 'skipped';
    const { message, path } = pending;
    if (message.answer === undefined && answer?.trim()) {
      message.answer = answer.trim();
      writeAtomic(path, JSON.stringify(message));
    }
    if (message.answer === undefined) {
      delete message.claim;
      writeAtomic(path, JSON.stringify(message));
      return 'retry';
    }

    try {
      await publish(message, path);
    } catch (error) {
      delete message.claim;
      writeAtomic(path, JSON.stringify(message));
      throw error;
    }
    unlinkSync(path);
    syncDirectory(directory);
    return 'published';
  } finally {
    release();
  }
}
