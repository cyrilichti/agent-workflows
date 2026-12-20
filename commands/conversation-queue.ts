import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureDirectory, fileError, hasEventMarker, historyPath, identifier, pathKey, pendingFiles, readHistory, syncDirectory, tryLock, writeAtomic } from './conversation-files.ts';

export type QueueKey = { platform: string; user_id: string };
export type ThreadKey = QueueKey & { conversation_id: string; thread_id: string };
export type MessageReference = QueueKey & { event_id: string };
export type ConversationEvent = MessageReference & ThreadKey & { text: string };

export type QueuedMessage = {
  sequence: number;
  event: ConversationEvent;
  // Null records an intentional no-reply decision. An absent answer needs inference.
  answer?: string | null;
  attempted?: boolean;
  replyIndex?: number;
  next?: Continuation;
  resume?: Continuation & { started?: boolean };
  claim?: { attempt: string; expiresAt: number; started?: boolean };
};

export type Continuation = { point: string; context?: Record<string, unknown>; failureReply: string };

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

function threadIdentity({ conversation_id, thread_id }: ThreadKey) {
  return JSON.stringify([conversation_id, thread_id]);
}

function processingLock(key: ThreadKey) {
  return 'processing-' + createHash('sha256').update(threadIdentity(key)).digest('hex');
}

function pendingHead(directory: string, key: ThreadKey) {
  let head: { path: string; message: QueuedMessage } | undefined;
  for (const name of pendingFiles(directory)) {
    const path = join(directory, name);
    const message = readPendingFile(path);
    if (message && message.event.conversation_id === key.conversation_id && message.event.thread_id === key.thread_id &&
        (!head || message.sequence < head.message.sequence)) head = { path, message };
  }
  return head;
}

export function pendingConversationThreads(root: string, key: QueueKey): ThreadKey[] {
  const directory = pendingUserDirectory(root, key);
  const threads = new Map<string, ThreadKey>();
  for (const name of pendingFiles(directory)) {
    const event = readPendingFile(join(directory, name))?.event;
    if (event) threads.set(threadIdentity(event), event);
  }
  return [...threads.values()];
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
        if (requiresExistingThread && !existsSync(history) && !pendingHead(pending, event) && !existsSync(history)) {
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

const CLAIM_DURATION_MS = 180_000;
// This includes the inference timeout and time to publish the reply.
const INFERENCE_CLAIM_MS = 3_720_000;

async function waitForProcessingLock(directory: string, thread: ThreadKey) {
  const lock = processingLock(thread);
  const deadline = performance.now() + 5000;
  while (true) {
    const release = tryLock(directory, lock);
    if (release) return release;
    if (performance.now() >= deadline) return;
    await delay(50);
  }
}

export function claimNextConversationMessage(root: string, key: ThreadKey, now = Date.now()) {
  const directory = pendingUserDirectory(root, key);
  if (!existsSync(directory)) return;
  const release = tryLock(directory, processingLock(key));
  if (!release) return;
  try {
    const head = pendingHead(directory, key);
    if (!head || (head.message.claim && head.message.claim.expiresAt > now)) return;
    const { message, path } = head;
    if (message.answer === undefined && message.resume?.started) {
      message.answer = message.resume.failureReply;
    }
    const attempt = randomUUID();
    message.claim = { attempt, expiresAt: now + CLAIM_DURATION_MS };
    writeAtomic(path, JSON.stringify(message));
    return {
      event: message.event, attempt, needsInference: message.answer === undefined,
      ...(message.resume ? { continuation: message.resume.point } : {}),
    };
  } finally {
    release();
  }
}

export async function beginConversationInference(root: string, reference: MessageReference, attempt: string, now = Date.now()) {
  const thread = readPendingMessage(root, reference)?.message.event;
  if (!thread) return;
  const directory = pendingUserDirectory(root, reference);
  const release = await waitForProcessingLock(directory, thread);
  if (!release) throw new Error('Conversation inference is busy.');
  try {
    const pending = readPendingMessage(root, reference);
    const claim = pending?.message.claim;
    const resume = pending?.message.resume;
    if (!pending || !claim || claim.attempt !== attempt || claim.expiresAt <= now ||
        claim.started || resume?.started || pending.message.answer !== undefined) return;
    claim.started = true;
    claim.expiresAt = now + INFERENCE_CLAIM_MS;
    if (resume) resume.started = true;
    writeAtomic(pending.path, JSON.stringify(pending.message));
    return { continuation: resume?.point ?? null };
  } finally {
    release();
  }
}

export async function finishConversationMessage(
  root: string,
  reference: MessageReference,
  attempt: string,
  answer: string | null | undefined,
  publish: (message: QueuedMessage, path: string) => Promise<void>,
  next?: Continuation,
): Promise<{ status: 'skipped' | 'retry' } | { status: 'continued' | 'published' | 'suppressed'; thread: ThreadKey }> {
  const thread = readPendingMessage(root, reference)?.message.event;
  if (!thread) return { status: 'skipped' };
  const directory = pendingUserDirectory(root, reference);
  const release = await waitForProcessingLock(directory, thread);
  if (!release) throw new Error('Conversation publication is busy.');
  try {
    const pending = readPendingMessage(root, reference);
    if (!pending || pending.message.claim?.attempt !== attempt) return { status: 'skipped' };
    const { message, path } = pending;
    const reply = answer === null && !message.resume && !next ? null : answer?.trim();
    if (message.answer === undefined && (reply === null || reply || message.resume?.started)) {
      message.answer = reply === null ? null : reply || message.resume!.failureReply;
      if (reply && next) message.next = next;
      writeAtomic(path, JSON.stringify(message));
    }
    if (message.answer === undefined) {
      delete message.claim;
      writeAtomic(path, JSON.stringify(message));
      return { status: 'retry' };
    }

    try {
      await publish(message, path);
    } catch (error) {
      delete message.claim;
      writeAtomic(path, JSON.stringify(message));
      throw error;
    }
    if (message.next) {
      message.resume = message.next;
      message.replyIndex = (message.replyIndex ?? 0) + 1;
      delete message.next;
      delete message.answer;
      delete message.attempted;
      delete message.claim;
      writeAtomic(path, JSON.stringify(message));
      return { status: 'continued', thread };
    }
    unlinkSync(path);
    syncDirectory(directory);
    return { status: message.answer === null ? 'suppressed' : 'published', thread };
  } finally {
    release();
  }
}
