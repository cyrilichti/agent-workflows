import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
import {
  admitMessage, beginConversationInference, claimNextConversationMessage, finishConversationMessage,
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

test('deduplicates admissions before and after the reply is published', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  assert.deepEqual(await Promise.all([admitMessage(root, root, first), admitMessage(root, root, first)]), ['queued', 'pending']);
  const claim = claimNextConversationMessage(root, first);
  assert.ok(claim?.needsInference);
  await finishConversationMessage(root, first, claim.attempt, 'Answer', async ({ event }) => recordProcessed(root, event));
  assert.equal(await admitMessage(root, root, first), 'completed');
  await assert.rejects(admitMessage(root, root, event('../outside')), /Invalid conversation identifier/);
});

test('an interrupted started continuation recovers its error reply without running again', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-continuation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('First');
  await admitMessage(root, root, first);
  const initial = claimNextConversationMessage(root, first, 0)!;
  assert.equal((await finishConversationMessage(root, first, initial.attempt, 'Starting', async () => {}, {
    point: 'execute', failureReply: 'The result could not be confirmed.',
  })).status, 'continued');
  const resume = claimNextConversationMessage(root, first, 1)!;
  assert.deepEqual(await beginConversationInference(root, first, resume.attempt, 2), { continuation: 'execute' });
  assert.equal(await beginConversationInference(root, first, resume.attempt, 3), undefined);
  assert.equal(claimNextConversationMessage(root, first, 1_000_000), undefined);
  const recovery = claimNextConversationMessage(root, first, 4_000_000)!;
  assert.equal(recovery.needsInference, false);
  assert.equal(await beginConversationInference(root, first, recovery.attempt, 4_000_001), undefined);
  assert.equal((await finishConversationMessage(root, first, recovery.attempt, undefined, async message => {
    assert.equal(message.answer, 'The result could not be confirmed.');
  })).status, 'published');
});

test('keeps an ordinary inference reserved after the initial claim would expire', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-inference-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('First');
  await admitMessage(root, root, first);
  const claim = claimNextConversationMessage(root, first, 0)!;
  assert.deepEqual(await beginConversationInference(root, first, claim.attempt, 1), { continuation: null });
  assert.equal(await beginConversationInference(root, first, claim.attempt, 2), undefined);
  assert.equal(claimNextConversationMessage(root, first, 181_000), undefined);
  assert.equal(claimNextConversationMessage(root, first, 3_300_001), undefined);
  assert.equal((await finishConversationMessage(root, first, claim.attempt, 'Done', async () => {})).status, 'published');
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
  const claim = claimNextConversationMessage(root, first);
  assert.ok(claim?.needsInference);
  await finishConversationMessage(root, first, claim.attempt, 'Answer', async ({ event }) => recordProcessed(root, event));
  assert.equal(await admitMessage(root, root, event('Later'), true), 'queued');
});

test('claims one head per user and thread and preserves order when a claim expires or publication is interrupted', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-claim-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  const next = event('A');
  const other = event('B', 'Bob');
  const separateThread = { ...event('C'), thread_id: 'Other' };
  const separateChannel = { ...event('D'), conversation_id: 'OtherRoom' };
  for (const message of [first, next, other, separateThread, separateChannel]) await admitMessage(root, root, message);

  const original = claimNextConversationMessage(root, next, 0);
  assert.ok(original?.needsInference);
  assert.deepEqual(original.event, first);
  assert.equal(claimNextConversationMessage(root, next, 1), undefined);
  assert.deepEqual(claimNextConversationMessage(root, other, 1)?.event, other);
  assert.deepEqual(claimNextConversationMessage(root, separateThread, 1)?.event, separateThread);
  assert.deepEqual(claimNextConversationMessage(root, separateChannel, 1)?.event, separateChannel);

  const later = 1_000_000;
  const recovery = claimNextConversationMessage(root, next, later);
  assert.ok(recovery?.needsInference);
  assert.deepEqual(recovery.event, first);
  const unexpected = () => assert.fail('Unexpected attempt to publish');
  assert.equal((await finishConversationMessage(root, first, original.attempt, 'Stale', unexpected)).status, 'skipped');
  assert.equal((await finishConversationMessage(root, first, recovery.attempt, undefined, unexpected)).status, 'retry');

  const ready = claimNextConversationMessage(root, first, later + 1);
  assert.ok(ready?.needsInference);
  await assert.rejects(finishConversationMessage(root, first, ready.attempt, 'Saved', async () => {
    throw new Error('Publication interrupted');
  }), /Publication interrupted/);
  const retry = claimNextConversationMessage(root, next, later + 2);
  assert.ok(retry);
  assert.equal(retry.needsInference, false);
  assert.deepEqual(retry.event, first);
  assert.equal((await finishConversationMessage(root, first, retry.attempt, 'Do not replace saved answer', async message => {
    assert.equal(message.answer, 'Saved');
  })).status, 'published');
  assert.deepEqual(claimNextConversationMessage(root, first, later + 2)?.event, next);
});
