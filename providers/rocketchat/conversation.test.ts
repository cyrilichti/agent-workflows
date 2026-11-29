import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConversationEvent } from './conversation.ts';

const config = { webhookToken: 'incoming', workspaceId: 'local', channelId: 'Room', botUserId: 'Agent' };
const event = { token: 'incoming', channel_id: 'Room', user_id: 'Alice', message_id: 'One', trigger_word: '@helper', text: '@helper Hello' };

test('authenticates a Rocket.Chat message and identifies its original thread', () => {
  assert.throws(() => normalizeConversationEvent({ ...event, token: 'other' }, config), /Unauthorized/);
  assert.equal(normalizeConversationEvent({ ...event, user_id: 'Agent' }, config), undefined);
  assert.equal(normalizeConversationEvent(event, config)?.thread_id, 'One');
  assert.deepEqual(normalizeConversationEvent({ ...event, tmid: 'One', message_id: 'Two' }, config), {
    platform: 'rocketchat', workspace_id: 'local', conversation_id: 'Room',
    thread_id: 'One', user_id: 'Alice', event_id: 'Two', text: 'Hello',
  });
});
