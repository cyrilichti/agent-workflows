import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRefineRelations } from './resolve-refine-item.ts';
import type { WorkItem } from '../../commands/read-item.ts';
import type { execFileSync } from 'node:child_process';

test('uses the Linear issue identifier and preserves the relation output', () => {
  const item = { id: 'uuid', identifier: 'ABC-27' } as WorkItem;
  const run = ((program: string, args: string[], options: { encoding: string }) => {
    assert.equal(program, 'linear');
    assert.deepEqual(args, ['issue', 'relation', 'list', 'ABC-27', '--no-input']);
    assert.deepEqual(options, { encoding: 'utf8' });
    return 'No relations\n';
  }) as typeof execFileSync;
  assert.equal(readRefineRelations(item, run), 'No relations\n');
});
