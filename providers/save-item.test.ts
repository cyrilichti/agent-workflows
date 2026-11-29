import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeSavedItem, parseMutationJson } from './save-item.ts';

test('normalizes a singleton record and preserves ID, title, and status fallbacks', () => {
  const input = { mode: 'update', item_id: 'previous', title: 'fallback', body: 'text' } as const;
  const record = parseMutationJson('notice\n[{"identifier":"ABC-1","name":"new","status":{"status":"open"},"state":{"name":"other"}}]');
  assert.deepEqual(normalizeSavedItem(record, input), {
    status: 'saved', item_id: 'ABC-1', item_reference: 'ABC-1', title: 'new', url: undefined, provider_status: 'open',
  });
  assert.equal(normalizeSavedItem({}, input).item_id, 'previous');
  assert.throws(() => normalizeSavedItem([{}, {}], input), /exactly one item/);
  assert.throws(() => parseMutationJson('no JSON'), /no JSON result/);
});
