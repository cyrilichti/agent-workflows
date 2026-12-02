import { randomUUID } from 'node:crypto';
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
  hotfix?: HotfixTurn;
};

export type HotfixCheckpoint = {
  stage: 'project' | 'report' | 'plan' | 'approval' | 'refinement';
  context: Record<string, unknown>;
  question: string;
  origin?: string;
  approval?: { token: string; revision: string };
  progress?: HotfixProgress;
  receipts?: HotfixReceipts;
  binding?: string;
};

export type HotfixMutation = 'ticket' | 'plan-publication' | 'delivery';
export type HotfixReceipts = {
  ticket?: { id: string; url: string };
  plan?: string;
  delivery?: { branch: string; request_id?: number; url?: string };
  publishedPlan?: boolean;
  inspection?: { request_id: number; head: string };
};

type HotfixTurn = {
  interrupted: string;
  origin?: string;
  outcome?: 'ready' | 'blocked' | 'cancelled';
  dispatch?: string;
  entered?: boolean;
  checkpoint?: HotfixCheckpoint;
  receipts?: HotfixReceipts;
  mutation?: HotfixMutation;
  activeObserved?: boolean;
  progress?: HotfixProgress;
  project?: string;
  binding?: string;
};

type HotfixProgress = { answer: string; published: boolean };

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

const CLAIM_DURATION_MS = 180_000;
const HOTFIX_CLAIM_DURATION_MS = 3_720_000;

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

export function claimNextConversationMessage(root: string, key: QueueKey, now = Date.now()) {
  const directory = pendingUserDirectory(root, key);
  if (!existsSync(directory)) return;
  const release = tryLock(directory, 'processing');
  if (!release) return;
  try {
    const head = pendingHead(root, key);
    if (!head || (head.message.claim && head.message.claim.expiresAt > now)) return;
    const { message, path } = head;
    if (message.hotfix?.entered && !message.answer) message.answer = interruptedHotfix(message.hotfix);
    if (message.hotfix) delete message.hotfix.dispatch;
    const attempt = randomUUID();
    message.claim = { attempt, expiresAt: now + CLAIM_DURATION_MS };
    writeAtomic(path, JSON.stringify(message));
    return { event: message.event, attempt, needsInference: !message.hotfix && message.answer === undefined };
  } finally {
    release();
  }
}

function interruptedHotfix(hotfix: HotfixTurn) {
  return [hotfix.interrupted, hotfix.receipts?.ticket?.url, hotfix.receipts?.delivery?.url].filter(Boolean).join('\n\n');
}

export async function withClaimedMessage<T>(
  root: string, reference: MessageReference, attempt: string,
  update: (message: QueuedMessage, save: () => void) => T | Promise<T>,
): Promise<T | undefined> {
  const directory = pendingUserDirectory(root, reference);
  if (!existsSync(directory)) return;
  const release = await waitForProcessingLock(directory);
  if (!release) throw new Error('Conversation update is busy.');
  try {
    const pending = readPendingMessage(root, reference);
    const claim = pending?.message.claim;
    if (!pending || !claim || claim.attempt !== attempt || claim.expiresAt <= Date.now()) return;
    return await update(pending.message, () => writeAtomic(pending.path, JSON.stringify(pending.message)));
  } finally {
    release();
  }
}

export async function routeHotfix(root: string, reference: MessageReference, attempt: string, interrupted: string) {
  return await withClaimedMessage(root, reference, attempt, (message, save) => {
    if (message.answer !== undefined || message.hotfix) return;
    message.hotfix = { interrupted };
    save();
    return 'routed' as const;
  });
}

export async function dispatchHotfix(root: string, reference: MessageReference, attempt: string) {
  return await withClaimedMessage(root, reference, attempt, (message, save) => {
    const hotfix = message.hotfix;
    if (!hotfix || message.answer !== undefined) return { status: 'publish' as const };
    if (hotfix.dispatch) return { status: 'claimed' as const };
    const dispatch = randomUUID();
    hotfix.dispatch = dispatch;
    message.claim!.expiresAt = Date.now() + HOTFIX_CLAIM_DURATION_MS;
    save();
    return { status: 'run' as const, dispatch };
  });
}

export async function enterHotfix(root: string, reference: MessageReference, attempt: string, dispatch: string,
  initialize?: (message: QueuedMessage) => void) {
  return await withClaimedMessage(root, reference, attempt, (message, save) => {
    const hotfix = message.hotfix;
    if (!hotfix || hotfix.dispatch !== dispatch || hotfix.entered) return;
    initialize?.(message);
    hotfix.entered = true;
    save();
    return 'entered' as const;
  });
}

export async function finishConversationMessage(
  root: string,
  reference: MessageReference,
  attempt: string,
  answer: string | undefined,
  publish: (message: QueuedMessage, path: string) => Promise<void>,
  dispatch?: string,
) {
  const directory = pendingUserDirectory(root, reference);
  if (!existsSync(directory)) return 'skipped';
  const release = await waitForProcessingLock(directory);
  if (!release) throw new Error('Conversation publication is busy.');
  try {
    const pending = readPendingMessage(root, reference);
    if (!pending || pending.message.claim?.attempt !== attempt) return 'skipped';
    const { message, path } = pending;
    const hotfix = message.hotfix;
    if (hotfix?.dispatch !== dispatch || (hotfix && !dispatch && !message.answer)) return 'skipped';
    // A worker that never entered made no writes. Retry its dispatch, not the initial classification.
    if (hotfix?.entered && message.answer === undefined) answer = interruptedHotfix(hotfix);
    if (hotfix && !hotfix.entered && message.answer === undefined) answer = undefined;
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
