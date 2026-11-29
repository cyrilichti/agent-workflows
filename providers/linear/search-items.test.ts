import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { findMatches } from './search-items.ts';

test('retries the search with Markdown code formatting for a slash command', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'linear');
    assert.equal(args[0], 'api');
    const nodes = args[2] === 'query=Run `/pick`' ? [{ id: 'issue', title: 'Run `/pick`' }] : [];
    return JSON.stringify({ data: { issues: { nodes } } });
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.equal(findMatches('Run /pick')[0]?.provider_id, 'issue');
  assert.deepEqual(cli.mock.calls.map(call => call.arguments[1]?.[2]),
    ['query=Run /pick', 'query=Run `/pick`']);
});
