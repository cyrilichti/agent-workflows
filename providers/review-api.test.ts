import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { postReview } from './review-api.ts';

test('posts JSON using the supplied headers and decodes the response', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[], options: { input: string }) => {
    assert.equal(program, 'glab');
    assert.deepEqual(args, ['api', '--hostname', 'gitlab.example', '--method', 'POST',
      '--header', 'Content-Type: application/json', '--input', '-', 'projects/12/discussions']);
    assert.deepEqual(JSON.parse(options.input), { body: 'review' });
    return '{"id":"note"}';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(postReview('glab', ['--header', 'Content-Type: application/json'],
    'gitlab.example', 'projects/12/discussions', { body: 'review' }), { id: 'note' });
});
