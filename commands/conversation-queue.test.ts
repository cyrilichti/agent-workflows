import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eventMarker, historyPath, pathKey, readHistory, writeAtomic } from './conversation-files.ts';
import { admitMessage, cleanCompletedMessages, drainMessages, userDirectory } from './conversation-queue.ts';

function event(event_id: string, user_id = 'Alice') {
  return {
    platform: 'testchat', workspace_id: 'local', conversation_id: 'Room',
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

test('cleans only legacy completed records backed by published history', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-completed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const confirmed = event('Published');
  const missingHistory = event('MissingHistory');
  const unconfirmed = event('Unconfirmed');
  const file = (message: ReturnType<typeof event>) => join(userDirectory(root, 'completed', message), pathKey(message.event_id) + '.json');
  for (const message of [confirmed, missingHistory, unconfirmed]) {
    writeAtomic(file(message), JSON.stringify({ event: message, published: message !== unconfirmed }));
  }
  recordProcessed(root, confirmed);
  recordProcessed(root, unconfirmed);
  cleanCompletedMessages(root, root);
  cleanCompletedMessages(root, root);
  assert.equal(existsSync(file(confirmed)), false);
  assert.equal(existsSync(file(missingHistory)), true);
  assert.equal(existsSync(file(unconfirmed)), true);
  assert.equal(await admitMessage(root, root, confirmed), 'completed');
});
