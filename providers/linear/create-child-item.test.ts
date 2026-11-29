import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childItemDestination } from './create-child-item.ts';

test('derives the child destination from the parent and rejects missing identifiers', () => {
  assert.deepEqual(childItemDestination({ id: 'parent', destination: { team: { id: 'team' }, project: { id: 'project' } } }), { team: 'team', project: 'project' });
  assert.throws(() => childItemDestination({ id: 'parent', destination: {} }), /Official parent/);
});
