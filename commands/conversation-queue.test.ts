import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
import {
  admitMessage, claimConversationMessage, drainMessages, finishConversationMessage,
  messageReference, nextConversationMessage,
} from './conversation-queue.ts';

function event(event_id: string, user_id = 'Alice') {
  return {
    platform: 'testchat', conversation_id: 'Room',
    thread_id: 'Root', user_id, event_id, text: event_id,
  };
}

function recordProcessed(root: string, message: ReturnType<typeof event>) {
  const path = historyPath(root, message);
  writeAtomic(path, readHistory(path) + eventMarker(message.event_id) + '\n');
}

test('orders each user queue independently and deduplicates deliveries', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  const second = event('A');
  const other = event('B', 'Bob');
  assert.deepEqual(await Promise.all([admitMessage(root, root, first), admitMessage(root, root, first)]), ['queued', 'pending']);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const answered: string[] = [];
  const processing = drainMessages(root, first, async ({ event }) => {
    if (event.event_id === 'Z') {
      started.resolve();
      await release.promise;
    }
    answered.push(event.event_id);
    recordProcessed(root, event);
  });
  await started.promise;
  try {
    await admitMessage(root, root, second);
    await admitMessage(root, root, other);
    assert.equal(await drainMessages(root, second, async () => assert.fail('Queue is already processing')), 0);
    assert.equal(await drainMessages(root, other, async ({ event }) => { answered.push(event.event_id); }), 1);
  } finally {
    release.resolve();
    assert.equal(await processing, 2);
  }
  assert.deepEqual(answered, ['B', 'Z', 'A']);
  assert.equal(await admitMessage(root, root, first), 'completed');
  await assert.rejects(admitMessage(root, root, event('../outside')), /Invalid conversation identifier/);
});

test('leaves a failed message pending and releases its processing lock', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const message = event('Z');
  await admitMessage(root, root, message);
  await assert.rejects(drainMessages(root, message, async () => { throw new Error('interrupted'); }), /interrupted/);
  assert.equal(await admitMessage(root, root, message), 'pending');
  assert.equal(await drainMessages(root, message, async () => { recordProcessed(root, message); }), 1);
  assert.equal(await admitMessage(root, root, message), 'completed');
});

test('admits a reply only if its thread has a pending message or existing history', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('First');
  const followup = event('Followup');
  assert.equal(await admitMessage(root, root, followup, true), 'ignored');
  await admitMessage(root, root, first);
  assert.equal(await admitMessage(root, root, { ...followup, conversation_id: 'OtherRoom' }, true), 'ignored');
  assert.equal(await admitMessage(root, root, { ...followup, thread_id: 'Other' }, true), 'ignored');
  assert.equal(await admitMessage(root, root, { ...followup, user_id: 'Bob' }, true), 'ignored');
  assert.equal(await admitMessage(root, root, followup, true), 'queued');
  await drainMessages(root, first, async ({ event }) => { recordProcessed(root, event); });
  assert.equal(await admitMessage(root, root, event('Later'), true), 'queued');
});

test('claims only the referenced head and fences attempts when recovering an expired claim', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-claim-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  const next = event('A');
  const other = event('B', 'Bob');
  for (const message of [first, next, other]) await admitMessage(root, root, message);

  assert.equal(nextConversationMessage(root, first, 0), messageReference(first));
  assert.equal(claimConversationMessage(root, next, 'out-of-order', 0), 'skipped');
  assert.equal(claimConversationMessage(root, first, 'original', 0), 'infer');
  assert.equal(claimConversationMessage(root, first, 'collision', 1), 'skipped');
  assert.equal(nextConversationMessage(root, next, 1), undefined);
  assert.equal(claimConversationMessage(root, other, 'parallel', 1), 'infer');

  const later = 1_000_000;
  assert.equal(nextConversationMessage(root, next, later), messageReference(first));
  assert.equal(claimConversationMessage(root, first, 'recovery', later), 'infer');
  const unexpected = () => assert.fail('Unexpected attempt to publish');
  assert.equal(await finishConversationMessage(root, first, 'original', 'Stale', unexpected), 'skipped');
  assert.equal(await finishConversationMessage(root, first, 'recovery', undefined, unexpected), 'retry');
  assert.equal(nextConversationMessage(root, next, later + 1), messageReference(first));

  assert.equal(claimConversationMessage(root, first, 'ready', later + 1), 'infer');
  await assert.rejects(finishConversationMessage(root, first, 'ready', 'Saved', async () => {
    throw new Error('Publication interrupted');
  }), /Publication interrupted/);
  assert.equal(claimConversationMessage(root, first, 'retry', later + 2), 'publish');
  assert.equal(await finishConversationMessage(root, first, 'retry', 'Do not replace saved answer', async message => {
    assert.equal(message.answer, 'Saved');
  }), 'published');
  assert.equal(nextConversationMessage(root, next, later + 2), messageReference(next));
});
