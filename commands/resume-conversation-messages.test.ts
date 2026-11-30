import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resumeConversationMessages } from './resume-conversation-messages.ts';

const key = (id: string) => id + '-' + createHash('sha256').update(id).digest('hex').slice(0, 32);

test('wakes only queues with pending files and reports failed wake-ups', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'conversation-resume-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = { provider: 'testchat', queueDirectory: directory, kestraWebhook: 'http://localhost/receive' };
  assert.deepEqual(await resumeConversationMessages(config, () => assert.fail('Empty state should not wake Kestra')), { resumed: 0, failed: 0 });
  const root = join(directory, 'pending', config.provider);
  const oldQueue = join(root, key('local'), key('Old'));
  await mkdir(oldQueue, { recursive: true });
  await writeFile(join(oldQueue, 'pending.json'), '{}');
  await mkdir(join(root, key('Empty')), { recursive: true });
  await writeFile(join(root, key('Empty'), 'sequence'), '1');
  for (const user of ['Alice', 'Bob', 'bad-dir']) {
    const queue = join(root, user === 'bad-dir' ? user : key(user));
    await mkdir(queue);
    await writeFile(join(queue, 'pending.json'), '{}');
  }
  const users: string[] = [];
  const result = await resumeConversationMessages(config, async (url, options) => {
    assert.equal(url, config.kestraWebhook);
    assert.equal(options?.method, 'POST');
    assert.equal(typeof options?.body, 'string');
    const body = JSON.parse(String(options?.body));
    assert.deepEqual(body, { platform: config.provider, user_id: body.user_id });
    users.push(body.user_id);
    return new Response(null, { status: body.user_id === 'Alice' ? 200 : 503 });
  });
  assert.deepEqual(users.sort(), ['Alice', 'Bob']);
  assert.deepEqual(result, { resumed: 1, failed: 1 });
});
