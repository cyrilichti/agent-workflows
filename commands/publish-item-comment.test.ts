import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishItemComment } from './publish-item-comment.ts';

test('publishes a ClickUp comment and returns its confirmed ID', () => {
  const result = publishItemComment('clickup', 'TASK-1', '**Ready**', (program, args) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args, ['comment', 'create', '--task', 'TASK-1', '--text', '**Ready**', '--markdown', '--output', 'json']);
    return '[{"id":"comment-1"}]';
  });
  assert.deepEqual(result, { status: 'published', published: true, comment_id: 'comment-1' });
});
