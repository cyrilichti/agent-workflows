import assert from 'node:assert/strict';
import test from 'node:test';
import { readQueueKey } from './conversation-message.ts';

test('accepts an internal wake-up for the configured provider and workspace', () => {
  const config = { provider: 'testchat', workspaceId: 'local' };
  const key = { platform: 'testchat', workspace_id: 'local', user_id: 'Alice' };
  assert.deepEqual(readQueueKey(key, config), key);
  assert.throws(() => readQueueKey({ ...key, platform: 'other' }, config), /Invalid conversation queue scope/);
  assert.throws(() => readQueueKey({ ...key, user_id: '../outside' }, config), /Invalid conversation identifier/);
});
