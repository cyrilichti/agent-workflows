import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveProposals } from './save-proposals.ts';

const proposals = ['First', 'Second', 'Third'].map(title => ({ title, body: 'Evidence and next action' }));

function fixture(failLabel?: string) {
  const events: string[] = [];
  const operations: NonNullable<Parameters<typeof saveProposals>[2]> = {
    save(_provider, input) {
      events.push(input.title);
      return { status: 'saved', item_id: input.title, item_reference: input.title,
        title: input.title, url: undefined, provider_status: undefined };
    },
    label(_provider, input) {
      events.push(`${input.item_id}:${input.label}`);
      return input.item_id === 'Second' && input.label === failLabel
        ? { status: 'failed', applied: false, reason: 'label_missing' }
        : { status: 'applied', applied: true };
    },
  };
  return { operations, events };
}

for (const provider of ['linear', 'clickup'] as const) {
  test(`${provider} caps creation in supplied order and applies both labels before the next item`, () => {
    const { operations, events } = fixture();
    const result = saveProposals(provider, { destination: 'list', proposals, max_tickets: 2 }, operations);
    assert.equal(result.status, 'saved');
    assert.deepEqual(events, ['First', 'First:proposal', 'First:agent-shaped',
      'Second', 'Second:proposal', 'Second:agent-shaped']);
  });
}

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

for (const provider of ['linear', 'clickup'] as const) {
  for (const failedLabel of ['proposal', 'agent-shaped']) {
    test(`${provider} reports remaining labels when ${failedLabel} fails without creating a duplicate`, () => {
      const { operations, events } = fixture(failedLabel);
      const result = saveProposals(provider, { destination: 'list', proposals }, operations);
      assert.equal(result.status, 'failed');
      if (result.status === 'failed') {
        assert.equal(result.stage, 'label_proposal');
        assert.equal(result.reason, 'label_missing');
        assert.deepEqual(result.created.map(item => item.item_reference), ['First']);
        assert.equal(result.pending?.item_reference, 'Second');
        assert.deepEqual(result.remaining_labels,
          failedLabel === 'proposal' ? ['proposal', 'agent-shaped'] : ['agent-shaped']);
      }
      assert.deepEqual(events, ['First', 'First:proposal', 'First:agent-shaped',
        'Second', 'Second:proposal', ...(failedLabel === 'agent-shaped' ? ['Second:agent-shaped'] : [])]);
    });
  }
}

test('reports the remaining label when the label command throws', () => {
  const { operations } = fixture();
  operations.label = (_provider, input) => {
    if (input.label === 'agent-shaped') throw new Error('connection lost');
    return { status: 'applied', applied: true };
  };
  const result = saveProposals('linear', { destination: 'list', proposals }, operations);
  assert.equal(result.status, 'failed');
  if (result.status === 'failed') {
    assert.equal(result.reason, 'connection lost');
    assert.equal(result.pending?.item_reference, 'First');
    assert.deepEqual(result.remaining_labels, ['agent-shaped']);
    assert.deepEqual(result.created, []);
  }
});
