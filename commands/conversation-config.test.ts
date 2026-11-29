import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { conversationConfig } from './conversation-config.ts';

test('uses fixed project directories and the generic model endpoint', () => {
  const config = conversationConfig('/checkout', {
    CONVERSATION_PROVIDER: 'testchat', CONVERSATION_PROVIDER_URL: 'http://localhost:3100',
    CONVERSATION_CHANNEL_ID: 'Room', CONVERSATION_WEBHOOK_TOKEN: 'incoming', CONVERSATION_BOT_USER_ID: 'Agent',
    CONVERSATION_BOT_TOKEN: 'test', SECRET_CONVERSATION_WEBHOOK_KEY: Buffer.from('key').toString('base64'),
    SECRET_BRIDGE_TOKEN: Buffer.from('token').toString('base64'), BRIDGE_HOST: '0.0.0.0', CONVERSATION_STATE_DIR: '/ignored',
  });
  assert.equal(config.stateDirectory, join('/checkout', '.local', 'conversation'));
  assert.equal(config.historyDirectory, join('/checkout', 'memory', 'conversations'));
  assert.equal(config.modelUrl, 'http://127.0.0.1:8787/');
  assert.equal(config.provider, 'testchat');
});
