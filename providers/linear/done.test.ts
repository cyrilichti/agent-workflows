import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import type { WorkItem } from '../../commands/read-item.ts';
import { readStatusesForWorkItem } from './done.ts';

test('uses the existing item context to resolve the completion status', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'linear');
    assert.deepEqual(args.slice(0, 3), ['team', 'states', 'KEY']);
    return '[{"id":"done","name":"Done","type":"completed"}]';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  const item = {
    id: 'uuid', identifier: 'KEY-1', status: { id: 'active', name: 'Started', type: 'started' },
    destination: { team: { id: 'team', key: 'KEY' } },
  } as WorkItem;
  const result = readStatusesForWorkItem(item);
  assert.equal(result.item_reference, 'KEY-1');
  assert.deepEqual(result.available_statuses, [{ id: 'done', name: 'Done', category: 'completed' }]);
  assert.equal(cli.mock.callCount(), 1);
});
