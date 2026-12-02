import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
import {
  admitMessage, claimNextConversationMessage, dispatchHotfix, enterHotfix,
  finishConversationMessage, readPendingMessage, routeHotfix,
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

test('fences duplicate hotfix dispatches and does not replay an interrupted worker', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-hotfix-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const message = event('Hotfix');
  await admitMessage(root, root, message);
  const claim = claimNextConversationMessage(root, message)!;
  assert.equal(await routeHotfix(root, message, claim.attempt, 'Interrupted'), 'routed');
  const dispatch = await dispatchHotfix(root, message, claim.attempt);
  assert.equal(dispatch?.status, 'run');
  if (dispatch?.status !== 'run') assert.fail('No worker dispatch');
  assert.deepEqual(await dispatchHotfix(root, message, claim.attempt), { status: 'claimed' });
  assert.equal(await enterHotfix(root, message, claim.attempt, dispatch.dispatch), 'entered');
  assert.equal(await enterHotfix(root, message, claim.attempt, dispatch.dispatch), undefined);
  const forbidden = async () => assert.fail('Stale execution published');
  assert.equal(await finishConversationMessage(root, message, claim.attempt, 'Success', forbidden), 'skipped');
  const retry = claimNextConversationMessage(root, message, Date.now() + 4_000_000)!;
  assert.equal(retry.needsInference, false);
  assert.equal(await finishConversationMessage(root, message, claim.attempt, undefined, forbidden, dispatch.dispatch), 'skipped');
  assert.deepEqual(await dispatchHotfix(root, message, retry.attempt), { status: 'publish' });
  assert.equal(await finishConversationMessage(root, message, retry.attempt, 'Success', async saved => {
    assert.equal(saved.answer, 'Interrupted');
  }), 'published');
});

test('reroutes a busy hotfix worker without running classification again', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-hotfix-busy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const message = event('Busy');
  await admitMessage(root, root, message);
  const claim = claimNextConversationMessage(root, message)!;
  assert.equal(await routeHotfix(root, message, claim.attempt, 'Interrupted'), 'routed');
  const dispatch = await dispatchHotfix(root, message, claim.attempt);
  if (dispatch?.status !== 'run') assert.fail('No worker dispatch');
  assert.equal(await finishConversationMessage(root, message, claim.attempt, 'This is not a reply',
    async () => assert.fail('Unentered worker published'), dispatch.dispatch), 'retry');
  const next = claimNextConversationMessage(root, message)!;
  assert.equal(next.needsInference, false);
  const retry = await dispatchHotfix(root, message, next.attempt);
  if (retry?.status !== 'run') assert.fail('No worker retry');
  assert.notEqual(retry.dispatch, dispatch.dispatch);
  assert.equal(await enterHotfix(root, message, next.attempt, dispatch.dispatch), undefined);
  assert.equal(await enterHotfix(root, message, next.attempt, retry.dispatch), 'entered');
});

test('records entry and its carried Hotfix question in one recoverable update', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-enter-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const message = event('Answer');
  await admitMessage(root, root, message);
  const claim = claimNextConversationMessage(root, message)!;
  await routeHotfix(root, message, claim.attempt, 'Interrupted');
  const dispatch = await dispatchHotfix(root, message, claim.attempt);
  if (dispatch?.status !== 'run') assert.fail('No dispatch');
  const checkpoint = { stage: 'approval' as const, question: 'Approve code?', context: { plan: 'plans/fix.plan.md' },
    origin: 'Original', progress: { answer: 'Working on it', published: false },
    receipts: { ticket: { id: 'B1', url: 'https://tickets.test/B1' } } };
  await assert.rejects(enterHotfix(root, message, claim.attempt, dispatch.dispatch, queued => {
    queued.hotfix!.checkpoint = checkpoint;
    throw new Error('Interrupted before writing');
  }), /Interrupted before writing/);
  assert.equal(readPendingMessage(root, message)?.message.hotfix?.entered, undefined);
  assert.equal(readPendingMessage(root, message)?.message.hotfix?.checkpoint, undefined);
  assert.equal(await enterHotfix(root, message, claim.attempt, dispatch.dispatch, queued => {
    queued.hotfix!.checkpoint = checkpoint;
    queued.hotfix!.receipts = checkpoint.receipts;
  }), 'entered');
  const recovered = claimNextConversationMessage(root, message, Date.now() + 4_000_000)!;
  assert.equal(recovered.needsInference, false);
  await finishConversationMessage(root, message, recovered.attempt, undefined, async queued => {
    assert.deepEqual(queued.hotfix?.checkpoint, checkpoint);
    assert.match(queued.answer ?? '', /tickets.test\/B1/);
  });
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

test('claims one head per user and preserves order when a claim expires or publication is interrupted', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-claim-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  const next = event('A');
  const other = event('B', 'Bob');
  for (const message of [first, next, other]) await admitMessage(root, root, message);

  const original = claimNextConversationMessage(root, next, 0);
  assert.ok(original?.needsInference);
  assert.deepEqual(original.event, first);
  assert.equal(claimNextConversationMessage(root, next, 1), undefined);
  assert.deepEqual(claimNextConversationMessage(root, other, 1)?.event, other);

  const later = 1_000_000;
  const recovery = claimNextConversationMessage(root, next, later);
  assert.ok(recovery?.needsInference);
  assert.deepEqual(recovery.event, first);
  const unexpected = () => assert.fail('Unexpected attempt to publish');
  assert.equal(await finishConversationMessage(root, first, original.attempt, 'Stale', unexpected), 'skipped');
  assert.equal(await finishConversationMessage(root, first, recovery.attempt, undefined, unexpected), 'retry');

  const ready = claimNextConversationMessage(root, first, later + 1);
  assert.ok(ready?.needsInference);
  await assert.rejects(finishConversationMessage(root, first, ready.attempt, 'Saved', async () => {
    throw new Error('Publication interrupted');
  }), /Publication interrupted/);
  const retry = claimNextConversationMessage(root, next, later + 2);
  assert.ok(retry);
  assert.equal(retry.needsInference, false);
  assert.deepEqual(retry.event, first);
  assert.equal(await finishConversationMessage(root, first, retry.attempt, 'Do not replace saved answer', async message => {
    assert.equal(message.answer, 'Saved');
  }), 'published');
  assert.deepEqual(claimNextConversationMessage(root, first, later + 2)?.event, next);
});
