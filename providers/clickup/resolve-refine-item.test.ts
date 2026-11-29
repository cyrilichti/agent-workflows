import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRefineRelations } from './resolve-refine-item.ts';

test('returns the unsupported-relations value for ClickUp', () => {
  assert.equal(readRefineRelations(), null);
});
