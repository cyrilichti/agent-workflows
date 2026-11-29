import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishItemComment } from './publish-item-comment.ts';

test('publishes to the resolved Linear identifier and verifies the comment URL', () => {
  const url = 'https://linear.app/acme/issue/ABC-27#comment-a1';
  const result = publishItemComment('uuid', '**ready**', (program, args, input) => {
    assert.equal(program, 'linear');
    if (args[1] === 'api') return '{"data":{"issue":{"identifier":"ABC-27"}}}';
    assert.deepEqual(args, ['issue', 'comment', 'add', 'ABC-27', '--body-file', '-', '--yes', '--no-input']);
    assert.equal(input, '**ready**');
    return 'Added comment to issue ' + url;
  }, JSON.parse);
  assert.deepEqual(result, { status: 'published', published: true, comment_url: url });
});
