import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { completedItems } from './cleanup-items.ts';

test('returns only completed items within the window', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args.slice(0, 4), ['task', 'search', '--tag', 'agent-inspected']);
    return JSON.stringify([
      { id: 'done', date_done: '0', status: { type: 'done' } },
      { id: 'late', date_done: '1000', status: { type: 'done' } },
      { id: 'open', date_done: '0', status: { type: 'custom' } },
    ]);
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(completedItems({ start: 0, end: 1000 }, time => time >= 0 && time < 1000), ['done']);
});
