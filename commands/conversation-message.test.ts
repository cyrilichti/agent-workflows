import assert from 'node:assert/strict';
import test from 'node:test';
import { readConversationReply, readConversationWork } from './conversation-message.ts';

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

test('separates the published reply from an opaque continuation and its context', () => {
  const control = {
    reply: 'Acknowledged', continuation: 'another_step',
    context: { reference: 'T-1' }, failure_reply: 'Interrupted',
  };
  assert.deepEqual(readConversationReply(JSON.stringify(control)), {
    reply: 'Acknowledged',
    next: { point: 'another_step', context: { reference: 'T-1' }, failureReply: 'Interrupted' },
  });
  assert.deepEqual(readConversationReply(JSON.stringify({ reply: 'Which project?', continuation: null })),
    { reply: 'Which project?' });
  assert.deepEqual(readConversationReply('Legacy reply'), { reply: 'Legacy reply' });
  for (const invalid of [{ continuation: '../elsewhere' }, { context: [] }]) {
    assert.deepEqual(readConversationReply(JSON.stringify({ ...control, ...invalid })), {});
  }
});

test('keeps the reply and continuation when the failure reply is missing or unusable', () => {
  for (const failure_reply of [undefined, '', null, 'x'.repeat(2001)]) {
    const answer = JSON.stringify({ reply: 'Acknowledged', continuation: 'another_step', failure_reply });
    assert.deepEqual(readConversationReply(answer), {
      reply: 'Acknowledged',
      next: { point: 'another_step', context: undefined, failureReply: 'I could not confirm the outcome of this request.' },
    });
  }
});
