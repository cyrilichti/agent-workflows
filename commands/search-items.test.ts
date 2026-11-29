import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { searchItems } from './search-items.ts';

test('dispatches title search to the specified provider', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string) => {
    if (program === 'linear') return '{"data":{"issues":{"nodes":[{"id":"issue","title":"Atlas"}]}}}';
    assert.equal(program, 'clickup-cli');
    return '[{"id":"task","name":"Atlas"}]';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.equal(searchItems('linear', 'Atlas')[0]?.provider_id, 'issue');
  assert.equal(searchItems('clickup', 'Atlas')[0]?.provider_id, 'task');
  assert.deepEqual(cli.mock.calls.map(call => call.arguments[0]), ['linear', 'clickup-cli']);
});
