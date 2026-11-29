import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { admitMessage, drainMessages } from './conversation-queue.ts';

function event(event_id: string, user_id = 'Alice') {
  return {
    platform: 'testchat', workspace_id: 'local', conversation_id: 'Room',
    thread_id: 'Root', user_id, event_id, text: event_id,
  };
}

test('orders each user queue independently and deduplicates deliveries', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = event('Z');
  const second = event('A');
  const other = event('B', 'Bob');
  assert.deepEqual(await Promise.all([admitMessage(root, first), admitMessage(root, first)]), ['queued', 'pending']);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const answered: string[] = [];
  const processing = drainMessages(root, first, async ({ event }) => {
    if (event.event_id === 'Z') {
      started.resolve();
      await release.promise;
    }
    answered.push(event.event_id);
  });
  await started.promise;
  try {
    await admitMessage(root, second);
    await admitMessage(root, other);
    assert.equal(await drainMessages(root, second, async () => assert.fail('Queue is already processing')), 0);
    assert.equal(await drainMessages(root, other, async ({ event }) => { answered.push(event.event_id); }), 1);
  } finally {
    release.resolve();
    assert.equal(await processing, 2);
  }
  assert.deepEqual(answered, ['B', 'Z', 'A']);
  assert.equal(await admitMessage(root, first), 'completed');
  await assert.rejects(admitMessage(root, event('../outside')), /Invalid conversation identifier/);
});

test('leaves a failed message pending and releases its processing lock', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const message = event('Z');
  await admitMessage(root, message);
  await assert.rejects(drainMessages(root, message, async () => { throw new Error('interrupted'); }), /interrupted/);
  assert.equal(await admitMessage(root, message), 'pending');
  assert.equal(await drainMessages(root, message, async () => {}), 1);
  assert.equal(await admitMessage(root, message), 'completed');
});

test('admits a reply only if its thread has a pending message or existing history', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-queue-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const history = join(root, 'history.md');
  const first = event('First');
  const followup = event('Followup');
  assert.equal(await admitMessage(root, followup, history), 'ignored');
  await admitMessage(root, first);
  assert.equal(await admitMessage(root, { ...followup, conversation_id: 'OtherRoom' }, history), 'ignored');
  assert.equal(await admitMessage(root, { ...followup, thread_id: 'Other' }, history), 'ignored');
  assert.equal(await admitMessage(root, { ...followup, user_id: 'Bob' }, history), 'ignored');
  assert.equal(await admitMessage(root, followup, history), 'queued');
  await drainMessages(root, first, async () => { writeFileSync(history, 'Previous exchange'); });
  assert.equal(await admitMessage(root, event('Later'), history), 'queued');
});
