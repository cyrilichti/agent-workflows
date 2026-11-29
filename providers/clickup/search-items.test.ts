import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { findMatches } from './search-items.ts';

test('normalizes spacing and returns the exact title before partial matches', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args.slice(0, 4), ['task', 'search', '--page', '0']);
    return JSON.stringify([
      { id: 'partial', name: 'Atlas North' },
      { id: 'exact', name: ' Team  Atlas ', status: { status: 'open' }, list: { name: 'Sprint' } },
      { id: 'second-partial', name: 'Team Atlas North' },
    ]);
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(findMatches('team atlas'), [
    { provider_id: 'exact', title: ' Team  Atlas ', status: 'open', destination: 'Sprint' },
    { provider_id: 'second-partial', title: 'Team Atlas North', status: null, destination: null },
  ]);
});
