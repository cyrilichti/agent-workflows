import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDiffBase } from './read-local-review-snapshot.ts';

test('requires a unique merge base and returns its full SHA', () => {
  const head = 'a'.repeat(40);
  const base = 'b'.repeat(40);
  const mergeBase = 'c'.repeat(40);
  assert.equal(resolveDiffBase({ base_sha: base, head_sha: head }, (...args) => {
    assert.deepEqual(args, ['merge-base', '--all', base, head]);
    return mergeBase + '\n';
  }), mergeBase);
  assert.throws(() => resolveDiffBase({ base_sha: base, head_sha: head },
    () => mergeBase + '\n' + base + '\n'), /no unique merge base/);
});
