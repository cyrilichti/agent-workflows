import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConversationEvent } from './conversation.ts';

const config = { webhookToken: 'incoming', workspaceId: 'local', botUserId: 'Agent', botMention: '' };
const event = { token: 'incoming', channel_id: 'Room', user_id: 'Alice', message_id: 'One', trigger_word: '@helper', text: '@helper Hello' };

test('authenticates a Rocket.Chat message and identifies its original thread', () => {
  assert.throws(() => normalizeConversationEvent({ ...event, token: 'other' }, config), /Unauthorized/);
  assert.equal(normalizeConversationEvent({ ...event, user_id: 'Agent' }, config), undefined);
  assert.equal(normalizeConversationEvent(event, config)?.event.thread_id, 'One');
  assert.equal(normalizeConversationEvent({ ...event, channel_id: 'OtherRoom' }, config)?.event.conversation_id, 'OtherRoom');
  assert.deepEqual(normalizeConversationEvent({ ...event, tmid: 'One', message_id: 'Two' }, config), {
    requiresExistingThread: false,
    event: { platform: 'rocketchat', workspace_id: 'local', conversation_id: 'Room',
      thread_id: 'One', user_id: 'Alice', event_id: 'Two', text: 'Hello' },
  });
});

test('opens a conversation by mention and identifies an unmentioned reply without Rocket.Chat trigger words', () => {
  const { trigger_word: _, ...withoutTrigger } = event;
  const configWithMention = { ...config, botMention: '@helper' };
  const opener = normalizeConversationEvent({ ...withoutTrigger, text: '@Helper Hello' }, configWithMention);
  assert.equal(opener?.requiresExistingThread, false);
  assert.equal(opener?.event.text, 'Hello');
  assert.equal(normalizeConversationEvent({ ...withoutTrigger, text: 'Unrelated' }, configWithMention), undefined);
  const followup = normalizeConversationEvent({ ...withoutTrigger, text: 'Follow-up', tmid: 'One', message_id: 'Two' }, configWithMention);
  assert.equal(followup?.requiresExistingThread, true);
  assert.equal(followup?.event.thread_id, 'One');
  assert.equal(followup?.event.text, 'Follow-up');
  assert.equal(normalizeConversationEvent({ ...withoutTrigger, text: '@Agent Hi' }, config)?.event.text, 'Hi');
});
