import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeItemReference } from './read-item.ts';

test('normalizes native item URLs through the selected provider', () => {
  assert.equal(normalizeItemReference('linear', 'https://linear.app/acme/issue/ITEM-1/title'), 'ITEM-1');
  assert.equal(normalizeItemReference('clickup', 'https://app.clickup.com/t/task-1'), 'task-1');
  assert.equal(normalizeItemReference('linear', 'ITEM-1'), 'ITEM-1');
  assert.throws(() => normalizeItemReference('clickup', 'https://linear.app/acme/issue/ITEM-1'), /Invalid clickup item URL/);
});
