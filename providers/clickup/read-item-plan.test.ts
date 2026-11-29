import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPlanComment } from './read-item-plan.ts';

test('extracts the exact plan and rejects a missing marker', () => {
  const marker = 'approved:\n\n';
  const plan = '# Plan\n\nA step.\n';
  assert.equal(extractPlanComment([{ id: '1', body: marker + '```markdown\n' + plan + '\n```' }], marker), plan);
  assert.throws(() => extractPlanComment([{ id: '2', body: plan }], marker), /No approved plan comment/);
});
