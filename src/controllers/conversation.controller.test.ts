import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRocketEvent } from './conversation.controller.ts';

const config = {
  webhookToken: 'webhook-test-token', kestraWebhook: 'http://localhost',
  workspaceId: 'local', roomId: 'TestRoom', agentId: 'Agent', agentToken: 'test-agent-token',
  rocketUrl: 'http://localhost', stateDirectory: '/unused',
};
const message = {
  token: config.webhookToken, channel_id: config.roomId,
  user_id: 'Alice', message_id: 'Message1', text: '@agent Open the discussion',
};

test('normalizes Rocket.Chat 9 root and thread webhook events', () => {
  assert.deepEqual(normalizeRocketEvent(message, config), {
    platform: 'rocketchat', workspace_id: 'local', conversation_id: 'TestRoom',
    user_id: 'Alice', thread_id: 'Message1', event_id: 'Message1', text: 'Open the discussion',
  });
  assert.deepEqual(normalizeRocketEvent({ ...message, message_id: 'Message2', tmid: 'Message1', text: 'Follow up' }, config), {
    platform: 'rocketchat', workspace_id: 'local', conversation_id: 'TestRoom',
    user_id: 'Alice', thread_id: 'Message1', event_id: 'Message2', text: 'Follow up',
  });
});

test('authenticates before filtering and rejects unsafe IDs', () => {
  assert.throws(() => normalizeRocketEvent({ ...message, token: 'wrong', bot: true }, config), { status: 401 });
  assert.throws(() => normalizeRocketEvent({ ...message, tmid: '../../outside' }, config), { status: 400 });
  for (const change of [{ bot: true }, { user_id: 'Agent' }, { channel_id: 'AnotherRoom' }, { isEdited: true }, { text: '@agent' }]) {
    assert.equal(normalizeRocketEvent({ ...message, ...change }, config), undefined);
  }
});
