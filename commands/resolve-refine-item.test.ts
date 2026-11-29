import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveRefineItem } from './resolve-refine-item.ts';

test('asks for an item reference before making a provider call', () => {
  assert.deepEqual(resolveRefineItem('linear', ' ', ''), { status: 'needs_reference', provider: 'linear' });
  assert.deepEqual(resolveRefineItem('clickup'), { status: 'needs_reference', provider: 'clickup' });
});
