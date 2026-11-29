import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WorkItem } from '../commands/read-item.ts';
import { describeWorkItemStatus, observeWorkItemStatus } from './done-item.ts';

test('preserves status precedence and distinguishes unavailability from failed observation', () => {
  const item = (status: unknown) => ({ status }) as WorkItem;
  assert.equal(describeWorkItemStatus(item(null)), 'unavailable');
  assert.equal(describeWorkItemStatus(item({ status: 'Done' })), 'Done');
  assert.deepEqual(observeWorkItemStatus(item({ id: 'done', name: 'Preferred', status: 'Native' })),
    { id: 'done', name: 'Preferred' });
  assert.throws(() => observeWorkItemStatus(item(null)), TypeError);
});
