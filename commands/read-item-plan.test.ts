import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readItemPlan } from './read-item-plan.ts';

test('dispatches approved plan extraction for both providers', () => {
  const marker = 'Agent-Workflows-Approved-Plan:\n\n';
  const plan = '# Example\n\nA step.\n';
  assert.equal(readItemPlan('linear', [{ id: '1', body: marker + plan }]), plan);
  assert.equal(readItemPlan('clickup', [{ id: '2', body: marker + '```markdown\n' + plan + '\n```' }]), plan);
  assert.throws(() => readItemPlan('clickup', [{ id: '1', body: marker + plan }]), /Invalid ClickUp approved plan fence/);
});
