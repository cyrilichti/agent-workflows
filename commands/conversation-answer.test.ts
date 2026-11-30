import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { publishConversationReply } from '../providers/rocketchat/conversation.ts';
import { answerMessage } from './conversation-answer.ts';
import { historyPath, pathKey, pendingFiles, writeAtomic } from './conversation-files.ts';
import { admitMessage, drainMessages, pendingUserDirectory } from './conversation-queue.ts';

test('leaves busy messages queued and reconciles an uncertain reply without another model call', { timeout: 5000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-answer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = {
    historyDirectory: join(root, 'memory', 'conversations'),
    modelUrl: 'http://bridge/', bridgeToken: 'test',
    providerUrl: 'http://rocket', botUserId: 'Agent', botToken: 'test',
  };
  const message = {
    platform: 'rocketchat', conversation_id: 'Room',
    thread_id: 'Root', user_id: 'Alice', event_id: 'A1', text: 'First question',
  };
  const history = historyPath(config.historyDirectory, message);
  assert.equal(history, join(config.historyDirectory, 'rocketchat', pathKey('Room'), pathKey('Root'), pathKey('Alice') + '.md'));
  const queueDirectory = join(config.historyDirectory, 'queue');
  writeAtomic(history, 'Previous answer\n');
  await admitMessage(queueDirectory, config.historyDirectory, message);
  await admitMessage(queueDirectory, config.historyDirectory, { ...message, event_id: 'A2', text: 'Follow-up' });

  const prompts: { history: string; text: string }[] = [];
  let busy = true;
  let modelCalls = 0;
  type Reply = { _id: string; rid: string; tmid: string; msg: string };
  const posts = new Map<string, Reply>();
  const fetchImpl: typeof fetch = async (resource, options) => {
    const url = String(resource);
    if (url === config.modelUrl) {
      modelCalls++;
      if (busy) return new Response(null, { status: 429 });
      const { prompt, textOnly } = JSON.parse(String(options?.body));
      assert.equal(textOnly, true);
      assert.match(prompt, /# Thread reply/);
      assert.match(prompt, /# Project lookup/);
      assert.match(prompt, /request a fresh lookup/);
      const input = JSON.parse(prompt.split('\n').at(-1));
      prompts.push(input);
      return Response.json({ status: 'completed', text: 'Answer to ' + input.text });
    }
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
  const drain = () => drainMessages(queueDirectory, message,
    (record, path) => answerMessage(record, path, config, publishConversationReply, fetchImpl));

  await assert.rejects(drain(), /message remains queued/);
  assert.equal(modelCalls, 1);
  assert.equal(pendingFiles(pendingUserDirectory(queueDirectory, message)).length, 2);
  assert.equal(readFileSync(history, 'utf8'), 'Previous answer\n');
  busy = false;
  await assert.rejects(drain(), /Lost connection/);
  assert.equal(await drain(), 2);
  assert.deepEqual(pendingFiles(pendingUserDirectory(queueDirectory, message)), []);
  assert.equal(existsSync(join(queueDirectory, 'completed')), false);
  assert.equal(await admitMessage(queueDirectory, config.historyDirectory, message), 'completed');
  assert.deepEqual(prompts.map(prompt => prompt.text), ['First question', 'Follow-up']);
  assert.match(prompts[0]?.history ?? '', /Previous answer/);
  assert.match(prompts[1]?.history ?? '', /Answer to First question/);
  assert.equal(posts.size, 2);
  assert.ok([...posts.values()].every(post => post.tmid === 'Root' && post.rid === 'Room'));
  assert.deepEqual(readFileSync(history, 'utf8').match(/<!-- event:A\d -->/g), ['<!-- event:A1 -->', '<!-- event:A2 -->']);
  assert.notEqual(historyPath(config.historyDirectory, { ...message, user_id: 'alice' }).toLowerCase(), history.toLowerCase());
  assert.notEqual(dirname(historyPath(config.historyDirectory, { ...message, thread_id: 'Other' })), dirname(history));
});

test('uses the thread to clarify a project and obtains fresh evidence before replying', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-evidence-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync('git', ['init', '-q'], { cwd: root });
  writeFileSync(join(root, 'README.md'), 'Selected backend\n');
  execFileSync('git', ['add', '--', 'README.md'], { cwd: root });
  const config = {
    historyDirectory: join(root, 'history'), modelUrl: 'http://bridge/', bridgeToken: 'test',
    providerUrl: 'http://rocket', botUserId: 'Agent', botToken: 'test',
    projects: () => allowed ? [{ project: 'Backend', path: root }, { project: 'Frontend', path: '/not-used' }] : [],
  };
  let allowed = true;
  const start = { platform: 'rocketchat', conversation_id: 'Room', thread_id: 'Root', user_id: 'Alice' };
  writeAtomic(historyPath(config.historyDirectory, { ...start, event_id: 'Old', text: '' }),
    'Earlier check: no pending changes.\n');
  const replies: string[] = [];
  const fetchImpl: typeof fetch = async (_resource, options) => {
    const { prompt } = JSON.parse(String(options?.body));
    const input = JSON.parse(prompt.split('\n').at(-1));
    let text = '{"lookup":true}';
    if (input.text === 'Résume le fil') {
      assert.doesNotMatch(input.history, /README\.md|Backend|Frontend/);
      return Response.json({ status: 'completed', text: 'Le projet est indisponible.' });
    }
    if (input.projects && input.text === 'Quels changements sont en attente ?') {
      text = 'Quel projet, Backend ou Frontend ?';
    } else if (input.projects) {
      assert.match(input.history, /Quel projet, Backend ou Frontend/);
      assert.match(input.history, /Earlier check: no pending changes/);
      if (input.evidence.length === 0) text = '{"project":"Backend","operation":"git-status"}';
      else {
        assert.match(input.evidence[0].evidence, /A  README\.md/);
        text = 'README.md est indexé.';
      }
    }
    return Response.json({ status: 'completed', text });
  };
  const publish = async (_event: unknown, answer: string) => { replies.push(answer); };
  const path = join(root, 'pending.json');
  await answerMessage({ sequence: 1, event: { ...start, event_id: 'A1', text: 'Quels changements sont en attente ?' } },
    path, config, publish, fetchImpl);
  await answerMessage({ sequence: 2, event: { ...start, event_id: 'A2', text: 'Backend' } }, path, config, publish, fetchImpl);
  assert.deepEqual(replies, ['Quel projet, Backend ou Frontend ?', 'README.md est indexé.']);
  const cached = JSON.parse(readFileSync(path, 'utf8'));
  allowed = false;
  await answerMessage(cached, path, config, publish, fetchImpl);
  assert.doesNotMatch(replies.at(-1) ?? '', /README\.md/);
  await answerMessage({ sequence: 3, event: { ...start, event_id: 'A3', text: 'Résume le fil' } },
    path, config, publish, fetchImpl);
  assert.equal(replies.at(-1), 'Le projet est indisponible.');
});
