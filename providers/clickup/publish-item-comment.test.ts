import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishItemComment } from './publish-item-comment.ts';

test('rejects an unconfirmed ClickUp comment even with an ID', () => {
  assert.throws(() => publishItemComment('task', '**ready**', (program, args) => {
    assert.equal(program, 'clickup-cli');
    assert.ok(args.includes('--markdown'));
    return '[{"id":"comment","success":false}]';
  }, JSON.parse), /ClickUp did not identify the created comment/);
});
