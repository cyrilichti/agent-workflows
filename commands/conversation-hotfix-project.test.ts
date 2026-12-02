import assert from 'node:assert/strict';
import test from 'node:test';
import { hotfixProjects, verifyHotfixProject } from './conversation-hotfix-project.ts';

test('limits projects to the sender and room configured for writes', () => {
  const config = JSON.stringify([{ id: 'shop', name: 'Shop', path: '/shop', users: ['Alice'], rooms: ['Room'],
    destination: '42', remote: 'origin', push_url: 'https://example.test/shop' }]);
  assert.equal(hotfixProjects({ user_id: 'Alice', conversation_id: 'Room' }, config)[0]?.id, 'shop');
  assert.deepEqual(hotfixProjects({ user_id: 'Bob', conversation_id: 'Room' }, config), []);
  assert.deepEqual(hotfixProjects({ user_id: 'Alice', conversation_id: 'Other' }, config), []);
  assert.throws(() => verifyHotfixProject({ user_id: 'Alice', conversation_id: 'Other' }, 'shop', config),
    /unavailable for Hotfix/);
  assert.throws(() => hotfixProjects({ user_id: 'Alice', conversation_id: 'Room' }, '{}'), /array/);
});
