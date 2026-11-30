import assert from 'node:assert/strict';
import test from 'node:test';
import { readQueueKey } from './conversation-message.ts';

test('accepts an internal wake-up for the configured provider', () => {
  const provider = 'testchat';
  const key = { platform: provider, user_id: 'Alice' };
  assert.deepEqual(readQueueKey(key, provider), key);
  assert.throws(() => readQueueKey({ ...key, platform: 'other' }, provider), /Invalid conversation queue scope/);
  assert.throws(() => readQueueKey({ ...key, user_id: '../outside' }, provider), /Invalid conversation identifier/);
});
