import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import type { WorkItem } from '../../commands/read-item.ts';
import { readStatusesForWorkItem } from './done.ts';

test('uses the existing item context to resolve the completion status', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args, ['list', 'get', 'list', '--output', 'json']);
    return '{"statuses":[{"id":"done","status":"Done","type":"done"}]}';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  const item = {
    id: 'task', status: { id: 'active', status: 'Started', type: 'custom' },
    destination: { list: { id: 'list' } },
  } as WorkItem;
  const result = readStatusesForWorkItem(item);
  assert.equal(result.item_reference, 'task');
  assert.deepEqual(result.available_statuses, [{ id: 'done', name: 'Done', category: 'completed' }]);
  assert.equal(cli.mock.callCount(), 1);
});
