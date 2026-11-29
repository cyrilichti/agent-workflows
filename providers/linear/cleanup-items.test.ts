import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { completedItems } from './cleanup-items.ts';

test('returns only completed items within the window', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'linear');
    assert.deepEqual(JSON.parse(args[3]!), { start: new Date(0).toISOString(), end: new Date(1000).toISOString(), after: null });
    return JSON.stringify({ data: { issues: {
      nodes: [
        { id: 'done', completedAt: new Date(0).toISOString(), state: { type: 'completed' } },
        { id: 'late', completedAt: new Date(1000).toISOString(), state: { type: 'completed' } },
        { id: 'open', completedAt: new Date(0).toISOString(), state: { type: 'started' } },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } });
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(completedItems({ start: 0, end: 1000 }, time => time >= 0 && time < 1000), ['done']);
});
