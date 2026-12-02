import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { publishConversationReply } from '../providers/rocketchat/conversation.ts';
import { conversationReplyId, publishStoredReply } from './conversation-answer.ts';
import { historyPath, hotfixOutcomePath, pathKey, pendingFiles, writeAtomic } from './conversation-files.ts';
import {
  admitMessage, claimNextConversationMessage, dispatchHotfix, enterHotfix,
  finishConversationMessage, messageReference, pendingUserDirectory, routeHotfix, withClaimedMessage,
} from './conversation-queue.ts';
import { readConversation } from './read-conversation.ts';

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

test('a saved Hotfix question releases the queue and resumes only in its original thread', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-hotfix-answer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const event = { platform: 'chat', conversation_id: 'Room', thread_id: 'Thread',
    event_id: 'A', user_id: 'User', text: 'Correct the bug' };
  await admitMessage(queue, root, event);
  const claim = claimNextConversationMessage(queue, event)!;
  await routeHotfix(queue, event, claim.attempt, 'Interrupted');
  const dispatch = await dispatchHotfix(queue, event, claim.attempt);
  if (dispatch?.status !== 'run') assert.fail('No dispatch');
  assert.equal(await enterHotfix(queue, event, claim.attempt, dispatch.dispatch), 'entered');
  const checkpoint = { stage: 'report' as const, question: 'What did you expect?',
    context: { project: 'shop' }, receipts: { ticket: { id: 'B1', url: 'https://tickets.test/B1' } } };
  await withClaimedMessage(queue, event, claim.attempt, (message, save) => {
    message.hotfix!.checkpoint = checkpoint;
    message.answer = checkpoint.question;
    save();
  });
  const config = { historyDirectory: root, providerUrl: 'http://chat', botUserId: 'Agent', botToken: 'test' };
  const publish = (record: Parameters<typeof publishStoredReply>[0], path: string) =>
    publishStoredReply(record, path, config, async (_event, answer, id) => {
      assert.equal(answer, checkpoint.question);
      assert.notEqual(id, conversationReplyId(event, 'hotfix-progress'));
    });
  assert.equal(await finishConversationMessage(queue, event, claim.attempt, undefined, publish, dispatch.dispatch), 'published');
  const other = { ...event, event_id: 'B', thread_id: 'Other', text: 'Other question' };
  const followup = { ...event, event_id: 'C', text: 'A confirmation email' };
  await admitMessage(queue, root, other);
  await admitMessage(queue, root, followup, true);
  assert.deepEqual(claimNextConversationMessage(queue, followup)?.event, other);
  assert.equal('hotfix_checkpoint' in readConversation(queue, root, messageReference(other)), false);
  const next = readConversation(queue, root, messageReference(followup));
  assert.ok(next.status === 'ready');
  assert.deepEqual(next.hotfix_checkpoint, checkpoint);
});

test('preserves terminal recovery evidence without reopening the Hotfix question', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-hotfix-outcome-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const event = { platform: 'chat', conversation_id: 'Room', thread_id: 'Thread',
    event_id: 'A', user_id: 'User', text: 'Correct the bug' };
  await admitMessage(queue, root, event);
  const claim = claimNextConversationMessage(queue, event)!;
  await routeHotfix(queue, event, claim.attempt, 'Interrupted');
  const dispatch = await dispatchHotfix(queue, event, claim.attempt);
  if (dispatch?.status !== 'run') assert.fail('No dispatch');
  await enterHotfix(queue, event, claim.attempt, dispatch.dispatch);
  const receipts = { ticket: { id: 'B1', url: 'https://tickets.test/B1' }, plan: 'plans/fix.plan.md' };
  await withClaimedMessage(queue, event, claim.attempt, (message, save) => {
    message.hotfix!.origin = 'Original';
    message.hotfix!.receipts = receipts;
    message.hotfix!.mutation = 'delivery';
    save();
  });
  const config = { historyDirectory: root, providerUrl: 'http://chat', botUserId: 'Agent', botToken: 'test' };
  assert.equal(await finishConversationMessage(queue, event, claim.attempt, undefined, (record, path) =>
    publishStoredReply(record, path, config, async () => {}), dispatch.dispatch), 'published');
  const outcome = JSON.parse(readFileSync(hotfixOutcomePath(root, event, 'Original'), 'utf8'));
  assert.deepEqual(outcome, { status: 'interrupted', receipts, unconfirmed_write: 'delivery', progress_confirmed: false });
  const followup = { ...event, event_id: 'B', text: 'Any news?' };
  await admitMessage(queue, root, followup, true);
  assert.equal('hotfix_checkpoint' in readConversation(queue, root, messageReference(followup)), false);
});
