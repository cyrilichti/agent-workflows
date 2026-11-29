import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyItemLabel } from './apply-item-label.ts';

test('reuses the existing Linear label and updates the human-readable issue identifier', () => {
  const calls: unknown[] = [];
  const result = applyItemLabel({ item_id: 'uuid', label: 'ready' }, (program, args, input) => {
    calls.push([program, args]);
    if (args[1] === 'api') {
      assert.match(input ?? '', /query FindLabel/);
      return JSON.stringify({ data: {
        issue: { identifier: 'ABC-27', team: { id: 'team' } },
        issueLabels: { nodes: [{ id: 'label', name: 'ready' }], pageInfo: { hasNextPage: false } },
      } });
    }
    return '';
  });
  assert.deepEqual(result, { status: 'applied', applied: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.at(-1), ['linear', ['issue', 'update', 'ABC-27', '--add-label', 'ready', '--no-input']]);
});
