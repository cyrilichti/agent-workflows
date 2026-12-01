import assert from 'node:assert/strict';
import test from 'node:test';
import { readConversationWork } from './conversation-message.ts';

test('accepts a work reference and attempt for the configured provider', () => {
  const provider = 'testchat';
  const work = { message_ref: 'testchat:Alice:Event', attempt: 'execution-1' };
  const expected = {
    reference: { platform: provider, user_id: 'Alice', event_id: 'Event' },
    attempt: work.attempt,
    answer: undefined,
  };
  assert.deepEqual(readConversationWork(work, provider), expected);
  assert.deepEqual(readConversationWork({ ...work, answer: 'Reply' }, provider), { ...expected, answer: 'Reply' });
  assert.throws(() => readConversationWork({ ...work, message_ref: 'other:Alice:Event' }, provider), /Invalid conversation queue scope/);
  assert.throws(() => readConversationWork({ ...work, message_ref: 'testchat:../outside:Event' }, provider), /Invalid conversation identifier/);
  assert.throws(() => readConversationWork({ ...work, attempt: '../outside' }, provider), /Invalid conversation identifier/);
  assert.throws(() => readConversationWork({ ...work, answer: {} }, provider), /Invalid conversation answer/);
});
