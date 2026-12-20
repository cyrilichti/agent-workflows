import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { publishConversationReply } from '../providers/rocketchat/conversation.ts';
import { publishStoredReply } from './conversation-answer.ts';
import { historyPath, pathKey, pendingFiles, writeAtomic } from './conversation-files.ts';
import { readConversationReply } from './conversation-message.ts';
import {
  admitMessage, beginConversationInference, claimNextConversationMessage, finishConversationMessage, messageReference,
  pendingUserDirectory,
} from './conversation-queue.ts';
import { readConversation } from './read-conversation.ts';
import { wakeNextConversationMessage } from './resume-conversation-messages.ts';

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
  const complete = async (event: typeof message, attempt: string, answer?: string) =>
    (await finishConversationMessage(queueDirectory, event, attempt, answer,
      (record, path) => publishStoredReply(record, path, config, publishConversationReply, fetchImpl))).status;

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

test('publishes the acknowledgment before waking the same message and records both replies once', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-intermediate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const event = { platform: 'testchat', conversation_id: 'Room', thread_id: 'Thread',
    user_id: 'Alice', event_id: 'First', text: 'Original request' };
  const later = { ...event, event_id: 'Later', text: 'Another question' };
  await admitMessage(queue, root, event);
  await admitMessage(queue, root, later);
  const initial = claimNextConversationMessage(queue, event)!;
  const replies = new Map<string, string>();
  const config = { historyDirectory: root, providerUrl: 'https://chat.test', botUserId: 'Agent', botToken: 'test' };
  const publish = (record: Parameters<typeof publishStoredReply>[0], path: string) =>
    publishStoredReply(record, path, config, async (target, answer, id, _config, attempted) => {
      assert.equal(target.thread_id, 'Thread');
      if (attempted) {
        assert.equal(replies.get(id), answer);
        return;
      }
      replies.set(id, answer);
      if (answer === 'Acknowledged') throw new Error('Connection lost after sending');
    });
  const continuation = { point: 'prepare', context: { ticket: 'T-1' }, failureReply: 'Interrupted' };
  await assert.rejects(finishConversationMessage(queue, event, initial.attempt, 'Acknowledged', publish, continuation));
  const recovery = claimNextConversationMessage(queue, event)!;
  assert.equal(recovery.needsInference, false);
  assert.equal(recovery.continuation, undefined);
  assert.equal((await finishConversationMessage(queue, event, recovery.attempt, undefined, publish)).status, 'continued');
  let resumedAttempt = '';
  assert.equal(await wakeNextConversationMessage('https://kestra.test', queue, event, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.message_ref, messageReference(event));
    assert.equal(body.continuation, 'prepare');
    assert.equal(body.needs_inference, true);
    resumedAttempt = body.attempt;
    return new Response(null, { status: 200 });
  }), 'started');
  assert.deepEqual(await beginConversationInference(queue, event, resumedAttempt), { continuation: 'prepare' });
  assert.deepEqual(readConversation(queue, root, messageReference(event)),
    { status: 'ready', text: 'Original request', history: '', continuation: 'prepare', context: { ticket: 'T-1' } });
  assert.equal((await finishConversationMessage(queue, event, resumedAttempt, 'Which project?', publish)).status, 'published');
  assert.deepEqual([...replies.values()], ['Acknowledged', 'Which project?']);
  const history = readFileSync(historyPath(root, event), 'utf8');
  assert.equal(history.match(/### User/g)?.length, 1);
  assert.ok(history.includes('Acknowledged') && history.includes('Which project?'));
  const approval = claimNextConversationMessage(queue, event)!;
  assert.deepEqual(approval.event, later);
  assert.equal((await finishConversationMessage(queue, later, approval.attempt, 'Work is in progress', publish, {
    point: 'execute', context: { plan: 'plan.md' }, failureReply: 'Work was interrupted.',
  })).status, 'continued');
  const execution = claimNextConversationMessage(queue, later)!;
  assert.deepEqual(await beginConversationInference(queue, later, execution.attempt), { continuation: 'execute' });
  assert.equal((await finishConversationMessage(queue, later, execution.attempt, 'Ready for review', publish)).status, 'published');
  assert.deepEqual([...replies.values()], ['Acknowledged', 'Which project?', 'Work is in progress', 'Ready for review']);
});

test('completes redundant follow-ups without posting and allows the next updated answer', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-followups-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const first = { platform: 'rocketchat', conversation_id: 'Room', thread_id: 'Thread',
    user_id: 'Alice', event_id: 'First', text: 'Le rapport est-il prêt ?' };
  const [repeat, reformulated, later] = [
    { ...first, event_id: 'Repeat' },
    { ...first, event_id: 'Reformulated', text: 'Le rapport est terminé ?' },
    { ...first, event_id: 'Later' },
  ] as const;
  for (const event of [first, repeat, reformulated, later]) await admitMessage(queue, root, event);

  const posts: string[] = [];
  const config = { historyDirectory: root, providerUrl: 'https://chat.test', botUserId: 'Agent', botToken: 'test' };
  const publish = (record: Parameters<typeof publishStoredReply>[0], path: string) =>
    publishStoredReply(record, path, config, async (_event, answer) => { posts.push(answer); });
  const claim = claimNextConversationMessage(queue, first)!;
  const firstAnswer = 'Le rapport est encore en cours.';
  assert.equal((await finishConversationMessage(queue, first, claim.attempt, firstAnswer, publish)).status, 'published');

  const silent = readConversationReply('{"reply":null,"continuation":null}');
  assert.deepEqual(silent, { reply: null });
  for (const event of [repeat, reformulated]) {
    const claim = claimNextConversationMessage(queue, event)!;
    assert.deepEqual(claim.event, event);
    const context = readConversation(queue, root, messageReference(event));
    assert.equal(context.status, 'ready');
    assert.ok(context.history.includes(`### Agent\n\n${firstAnswer}`));
    assert.equal((await finishConversationMessage(queue, event, claim.attempt, silent.reply, publish)).status, 'suppressed');
    assert.equal(await admitMessage(queue, root, event), 'completed');
  }

  const update = claimNextConversationMessage(queue, later)!;
  assert.deepEqual(update.event, later);
  const updatedAnswer = 'Le rapport est maintenant prêt.';
  assert.equal((await finishConversationMessage(queue, later, update.attempt, updatedAnswer, publish)).status, 'published');
  assert.deepEqual(posts, [firstAnswer, updatedAnswer]);
});

test('answers separate threads independently and makes each reply available to its own follow-up', { timeout: 5000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-parallel-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const first = { platform: 'rocketchat', conversation_id: 'General', thread_id: 'First',
    user_id: 'Alice', event_id: 'First', text: 'First question' };
  const second = { ...first, thread_id: 'Second', event_id: 'Second', text: 'Second question' };
  const followup = { ...first, event_id: 'Followup', text: 'Follow-up question' };
  for (const event of [first, second, followup]) await admitMessage(queue, root, event);

  const start = async (event: typeof first) => {
    let attempt = '';
    const status = await wakeNextConversationMessage('https://kestra.test', queue, event, async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.message_ref, messageReference(event));
      attempt = body.attempt;
      return new Response(null, { status: 200 });
    });
    if (status === 'skipped') return;
    assert.equal(status, 'started');
    assert.deepEqual(await beginConversationInference(queue, event, attempt), { continuation: null });
    return attempt;
  };
  const firstAttempt = await start(first);
  const secondAttempt = await start(second);
  assert.ok(firstAttempt && secondAttempt);
  assert.equal(await start(followup), undefined);

  const releaseFirst = Promise.withResolvers<void>();
  const startedPublishingFirst = Promise.withResolvers<void>();
  const posts: [string, string][] = [];
  const config = { historyDirectory: root, providerUrl: 'https://chat.test', botUserId: 'Agent', botToken: 'test' };
  const publish = (record: Parameters<typeof publishStoredReply>[0], path: string) =>
    publishStoredReply(record, path, config, async (event, answer) => {
      if (event.event_id === first.event_id) {
        startedPublishingFirst.resolve();
        await releaseFirst.promise;
      }
      posts.push([event.thread_id, answer]);
    });
  const publishing = finishConversationMessage(queue, first, firstAttempt, 'First answer', publish);
  try {
    await startedPublishingFirst.promise;
    assert.equal((await finishConversationMessage(queue, second, secondAttempt, 'Second answer', publish)).status, 'published');
    assert.equal(await start(followup), undefined);
  } finally {
    releaseFirst.resolve();
    assert.equal((await publishing).status, 'published');
  }
  assert.deepEqual(posts, [['Second', 'Second answer'], ['First', 'First answer']]);
  assert.ok(await start(followup));
  const context = readConversation(queue, root, messageReference(followup));
  assert.equal(context.status, 'ready');
  assert.match(context.history, /First answer/);
  assert.doesNotMatch(context.history, /Second answer/);
});
