import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBlockingRelation } from './create-blocking-relations.ts';

test('sends the blocked item and blocker in their native order', () => {
  const calls: unknown[] = [];
  createBlockingRelation('blocked', 'blocker', (program, args) => {
    calls.push([program, args]);
    return '';
  });
  assert.deepEqual(calls, [['clickup-cli', ['task', 'add-dep', 'blocked', '--depends-on', 'blocker', '--output', 'json']]]);
});
