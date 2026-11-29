import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveItem } from './save-item.ts';

test('escapes literal leading at signs and reads a singleton task response', () => {
  const result = saveItem({ mode: 'create', title: '@title', body: '@body', destination: 'list' },
    (program, args) => {
      assert.equal(program, 'clickup-cli');
      assert.deepEqual(args, ['task', 'create', '--list', 'list', '--name', '@@title', '--description', '@@body', '--output', 'json']);
      return '[{"id":"task","name":"@title","status":{"status":"open"}}]';
    });
  assert.equal(result.item_reference, 'task');
  assert.equal(result.title, '@title');
  assert.equal(result.provider_status, 'open');
});
