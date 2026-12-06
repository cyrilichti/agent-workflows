import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathKey } from './conversation-files.ts';
import { admitMessage, claimNextConversationMessage } from './conversation-queue.ts';
import { resumeConversationMessages } from './resume-conversation-messages.ts';

test('wakes the oldest eligible message in each thread and reports failed wake-ups', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'conversation-resume-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = { provider: 'testchat', queueDirectory: directory, kestraWebhook: 'http://localhost/receive' };
  assert.deepEqual(await resumeConversationMessages(config, () => assert.fail('Empty state should not wake Kestra')), { resumed: 0, failed: 0 });
  const root = join(directory, 'pending', config.provider);
  const oldQueue = join(root, pathKey('local'), pathKey('Old'));
  await mkdir(oldQueue, { recursive: true });
  await writeFile(join(oldQueue, 'pending.json'), '{}');
  await mkdir(join(root, pathKey('Empty')), { recursive: true });
  await writeFile(join(root, pathKey('Empty'), 'sequence'), '1');
  for (const [user_id, event_id, thread_id] of [
    ['Alice', 'Z', 'First'], ['Alice', 'A', 'First'], ['Alice', 'D', 'Second'],
    ['Alice', 'C', 'Busy'], ['Alice', 'E', 'Busy'], ['Bob', 'B', 'First'],
  ] as const) {
    await admitMessage(directory, directory, {
      platform: config.provider, user_id, event_id,
      conversation_id: 'Room', thread_id, text: 'Question',
    });
  }
  assert.ok(claimNextConversationMessage(directory, {
    platform: config.provider, user_id: 'Alice', conversation_id: 'Room', thread_id: 'Busy',
  })?.needsInference);
  await mkdir(join(root, 'bad-dir'), { recursive: true });
  const references: string[] = [];
  const result = await resumeConversationMessages(config, async (url, options) => {
    assert.equal(url, config.kestraWebhook);
    assert.equal(options?.method, 'POST');
    const body = JSON.parse(String(options?.body));
    assert.match(body.attempt, /^[0-9a-f-]{36}$/);
    assert.equal(body.needs_inference, true);
    assert.equal(body.platform, config.provider);
    assert.match(body.session_id, /^[0-9a-f]{64}$/);
    references.push(body.message_ref);
    return new Response(null, { status: body.message_ref.includes(':Alice:') ? 200 : 503 });
  });
  assert.deepEqual(references.sort(), ['testchat:Alice:D', 'testchat:Alice:Z', 'testchat:Bob:B']);
  assert.deepEqual(result, { resumed: 2, failed: 1 });
});
