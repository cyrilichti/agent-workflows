import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { publishConversationReply } from '../providers/rocketchat/conversation.ts';
import { publishStoredReply } from './conversation-answer.ts';
import { historyPath, pathKey, pendingFiles, writeAtomic } from './conversation-files.ts';
import { admitMessage, claimNextConversationMessage, finishConversationMessage, pendingUserDirectory } from './conversation-queue.ts';

test('records the reply once and reconciles uncertain delivery with a stable reply ID', { timeout: 5000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-answer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = {
    historyDirectory: join(root, 'memory', 'conversations'),
    providerUrl: 'http://rocket', botUserId: 'Agent', botToken: 'test',
  };
  const message = {
    platform: 'rocketchat', conversation_id: 'Room',
    thread_id: 'Root', user_id: 'Alice', event_id: 'A1', text: 'First question',
  };
  const followup = { ...message, event_id: 'A2', text: 'Follow-up' };
  const history = historyPath(config.historyDirectory, message);
  assert.equal(history, join(config.historyDirectory, 'rocketchat', pathKey('Room'), pathKey('Root'), pathKey('Alice') + '.md'));
  const queueDirectory = join(config.historyDirectory, 'queue');
  writeAtomic(history, 'Previous answer\n');
  await admitMessage(queueDirectory, config.historyDirectory, message);
  await admitMessage(queueDirectory, config.historyDirectory, followup);

  type Reply = { _id: string; rid: string; tmid: string; msg: string };
  const posts = new Map<string, Reply>();
  const fetchImpl: typeof fetch = async (resource, options) => {
    const url = String(resource);
    if (url.includes('chat.getMessage')) {
      const reply = posts.get(new URL(url).searchParams.get('msgId') ?? '');
      assert.ok(reply);
      return Response.json({ success: true, message: { ...reply, u: { _id: 'Agent' } } });
    }
    assert.match(url, /chat\.sendMessage$/);
    const { message: reply } = JSON.parse(String(options?.body)) as { message: Reply };
    posts.set(reply._id, reply);
    if (posts.size === 1) throw new Error('Lost connection after publication');
    return Response.json({ success: true, message: { ...reply, u: { _id: 'Agent' } } });
  };
  const complete = (event: typeof message, attempt: string, answer?: string) =>
    finishConversationMessage(queueDirectory, event, attempt, answer,
      (record, path) => publishStoredReply(record, path, config, publishConversationReply, fetchImpl));

  const first = claimNextConversationMessage(queueDirectory, message);
  assert.ok(first?.needsInference);
  assert.equal(await complete(message, first.attempt), 'retry');
  assert.equal(pendingFiles(pendingUserDirectory(queueDirectory, message)).length, 2);
  assert.equal(readFileSync(history, 'utf8'), 'Previous answer\n');

  const second = claimNextConversationMessage(queueDirectory, message);
  assert.ok(second?.needsInference);
  await assert.rejects(complete(message, second.attempt, 'Answer to first message'), /Lost connection/);
  const reconcile = claimNextConversationMessage(queueDirectory, message);
  assert.ok(reconcile && !reconcile.needsInference);
  assert.equal(await complete(message, reconcile.attempt), 'published');
  const last = claimNextConversationMessage(queueDirectory, followup);
  assert.ok(last?.needsInference);
  assert.equal(await complete(followup, last.attempt, 'Answer to follow-up'), 'published');

  assert.deepEqual(pendingFiles(pendingUserDirectory(queueDirectory, message)), []);
  assert.equal(existsSync(join(queueDirectory, 'completed')), false);
  assert.equal(await admitMessage(queueDirectory, config.historyDirectory, message), 'completed');
  assert.deepEqual([...posts.values()].map(post => post.msg), ['Answer to first message', 'Answer to follow-up']);
  assert.ok([...posts.values()].every(post => post.tmid === 'Root' && post.rid === 'Room'));
  assert.deepEqual(readFileSync(history, 'utf8').match(/<!-- event:A\d -->/g), ['<!-- event:A1 -->', '<!-- event:A2 -->']);
  assert.notEqual(historyPath(config.historyDirectory, { ...message, user_id: 'alice' }).toLowerCase(), history.toLowerCase());
  assert.notEqual(dirname(historyPath(config.historyDirectory, { ...message, thread_id: 'Other' })), dirname(history));
});
