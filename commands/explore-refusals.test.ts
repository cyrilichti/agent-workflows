import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyFeedback, listRefusals } from './explore-refusals.ts';
import type { WorkItem } from './read-item.ts';

function fixture() {
  const item: WorkItem = { id: 'item-1', title: 'Export report as PDF',
    description: '## Finding\n\nReports can only be exported as CSV.\n\nExtra details.',
    url: 'https://linear.app/issue/ITEM-1', status: {}, closed: false,
    destination: {}, labels: ['proposal', 'reports'], comments: [], request_backlinks: [] };
  const events: string[] = [];
  let failRemoval = true;
  const operations: NonNullable<Parameters<typeof applyFeedback>[3]> = {
    read(_provider, reference) {
      assert.equal(reference, 'ITEM-1');
      return item;
    },
    comment(_provider, id, body) {
      assert.equal(id, item.id);
      item.comments.push({ id: 'comment-1', body });
      events.push('comment');
      return { status: 'published', published: true, comment_url: `${item.url}#comment-1` };
    },
    label(_provider, input) {
      assert.deepEqual(input, { item_id: item.id, label: 'proposal', operation: 'remove' });
      events.push('remove');
      if (failRemoval) {
        failRemoval = false;
        return { status: 'failed', applied: false, reason: 'provider_failure' };
      }
      item.labels = item.labels.filter(label => label !== 'proposal');
      return { status: 'removed', applied: true };
    },
    close(id) {
      assert.equal(id, item.id);
      item.closed = true;
      events.push('close');
    },
  };
  return { item, events, operations };
}

test('acceptance preserves agent-shaped and unrelated labels and retries only a failed removal', () => {
  const { item, events, operations } = fixture();
  item.labels.push('agent-shaped');
  const input = { reference: 'ITEM-1', decision: 'accept' as const };
  assert.throws(() => applyFeedback('linear', '', input, operations), /Acceptance recorded/);
  assert.equal(applyFeedback('linear', '', input, operations).status, 'accepted');
  assert.equal(applyFeedback('linear', '', input, operations).status, 'accepted');
  assert.deepEqual(events, ['comment', 'remove', 'remove']);
  assert.equal(item.closed, false);
  assert.deepEqual(item.labels, ['reports', 'agent-shaped']);
});

test('refusal keeps the proposal tag and retries indexing without closing twice', t => {
  const root = mkdtempSync(join(tmpdir(), 'explore-refusals-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const index = join(root, 'index.md');
  assert.deepEqual(listRefusals(index), []);
  mkdirSync(index);
  const { item, events, operations } = fixture();
  const input = { reference: 'ITEM-1', decision: 'reject' as const, reason: 'CSV is sufficient.' };
  assert.throws(() => applyFeedback('linear', index, input, operations), /EISDIR/);
  rmSync(index, { recursive: true });
  writeFileSync(index, '# Proposal refusals\n\nProject notes.\n');
  assert.equal(applyFeedback('linear', index, input, operations).status, 'rejected');
  assert.equal(applyFeedback('linear', index, input, operations).status, 'rejected');
  assert.deepEqual(events, ['close']);
  assert.deepEqual(item.labels, ['proposal', 'reports']);
  assert.deepEqual(listRefusals(index), [{ provider: 'linear', item_id: item.id, url: item.url,
    summary: 'Export report as PDF\n\nReports can only be exported as CSV.', reason: 'CSV is sufficient.' }]);
  const markdown = readFileSync(index, 'utf8');
  assert.ok(markdown.startsWith('# Proposal refusals\n\nProject notes.\n'));
  assert.equal(markdown.match(/<!-- explore-refusal /g)?.length, 1);
  assert.ok(markdown.includes('- [item-1](<https://linear.app/issue/ITEM-1>)'));
  assert.throws(() => applyFeedback('linear', index, { ...input, decision: 'accept' }, operations),
    /Reopening requires an explicit request/);
});
