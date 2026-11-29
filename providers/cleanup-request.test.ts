import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { api } from './cleanup-request.ts';

test('parses the JSON response for the exact cleanup API host and path', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'glab');
    assert.deepEqual(args, ['api', '--hostname', 'gitlab.example', 'projects/12']);
    return '{"id":12}';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(api('glab', 'gitlab.example', 'projects/12'), { id: 12 });
});
