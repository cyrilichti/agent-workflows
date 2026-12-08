import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanupExpired, cleanupTimeout, setCleanupDeadline } from './cleanup-budget.ts';

test('bounds subprocess time by the remaining budget without affecting other entrypoints', () => {
  assert.equal(cleanupTimeout(25_000), 25_000);
  setCleanupDeadline(performance.now() + 2000);
  assert.equal(cleanupTimeout(100), 100);
  assert.ok(cleanupTimeout(25_000)! <= 2000);
  assert.equal(cleanupExpired(), false);
  setCleanupDeadline(performance.now() - 1);
  assert.equal(cleanupExpired(), true);
  assert.throws(() => cleanupTimeout(25_000), /time budget exhausted/);
});
