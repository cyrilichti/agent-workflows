import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveProposals } from './save-proposals.ts';

const proposals = ['First', 'Second', 'Third'].map(title => ({ title, body: 'Evidence and next action' }));

function fixture(failLabel = false) {
  const events: string[] = [];
  const operations: NonNullable<Parameters<typeof saveProposals>[2]> = {
    save(_provider, input) {
      events.push(input.title);
      return { status: 'saved', item_id: input.title, item_reference: input.title,
        title: input.title, url: undefined, provider_status: undefined };
    },
    label(_provider, input) {
      events.push(`${input.item_id}:${input.label}`);
      return failLabel
        ? { status: 'failed', applied: false, reason: 'label_missing' }
        : { status: 'applied', applied: true };
    },
  };
  return { operations, events };
}

test('caps creation in supplied order and labels each saved item', () => {
  const { operations, events } = fixture();
  const result = saveProposals('clickup', { destination: 'list', proposals, max_tickets: 2 }, operations);
  assert.equal(result.status, 'saved');
  assert.deepEqual(events, ['First', 'First:proposal', 'Second', 'Second:proposal']);
});

test('treats a minimum alone as a target and permits empty results and a zero cap', () => {
  const { operations, events } = fixture();
  const input = { destination: 'list', proposals };
  assert.deepEqual(saveProposals('clickup', { ...input, max_tickets: 0 }, operations),
    { status: 'saved', created: [], shortfall: 0 });
  assert.deepEqual(saveProposals('clickup', { ...input, proposals: [], min_tickets: 2 }, operations),
    { status: 'saved', created: [], shortfall: 2 });
  assert.throws(() => saveProposals('clickup', { ...input, min_tickets: 3, max_tickets: 2 }, operations),
    /must not exceed/);
  assert.deepEqual(events, []);
  const result = saveProposals('clickup', { ...input, min_tickets: 5 }, operations);
  assert.equal(result.status, 'saved');
  if (result.status === 'saved') assert.equal(result.shortfall, 2);
});

test('reports the created item when labeling fails so it can be recovered without creating a duplicate', () => {
  const { operations, events } = fixture(true);
  const result = saveProposals('linear', { destination: { team: 'team' }, proposals }, operations);
  assert.equal(result.status, 'failed');
  if (result.status === 'failed') {
    assert.equal(result.stage, 'label_proposal');
    assert.equal(result.pending?.item_reference, 'First');
  }
  assert.deepEqual(events, ['First', 'First:proposal']);
});
