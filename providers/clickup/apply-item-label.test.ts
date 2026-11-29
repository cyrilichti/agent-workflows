import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyItemLabel } from './apply-item-label.ts';

test('maps a missing ClickUp tag to the command failure reason', () => {
  const result = applyItemLabel({ item_id: 'task', label: 'missing' }, (program, args) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args, ['task', 'add-tag', 'task', 'missing', '--output', 'json']);
    throw new Error('Unknown tag');
  });
  assert.deepEqual(result, { status: 'failed', applied: false, reason: 'label_missing' });
});
