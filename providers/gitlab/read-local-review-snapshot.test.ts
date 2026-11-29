import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDiffBase } from './read-local-review-snapshot.ts';

test('recovers the start commit and verifies the advertised GitLab base', () => {
  const head = 'a'.repeat(40);
  const base = 'b'.repeat(40);
  const start = 'c'.repeat(40);
  const comparison = { base_sha: base, head_sha: head, start_sha: start };
  const events: unknown[] = [];
  assert.equal(resolveDiffBase(comparison, (...args) => {
    events.push(args);
    return base + '\n';
  }, sha => events.push(['ensure', sha])), base);
  assert.deepEqual(events, [['ensure', start], ['merge-base', start, head]]);
  assert.throws(() => resolveDiffBase(comparison, () => head, () => {}), /base does not match/);
});
