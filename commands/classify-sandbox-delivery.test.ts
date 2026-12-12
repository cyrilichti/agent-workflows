import assert from 'node:assert/strict';
import test from 'node:test';
import { classifySandboxDelivery } from './classify-sandbox-delivery.ts';

const delivery = '## Inspect result\n\n**Request github/acme#1:** inspection published\n**Item DEV-1:** agent-inspected applied';
const bridge = (value: unknown) => JSON.stringify({ status: 'completed', text: JSON.stringify(value) });

test('classifies inspection independently and keeps the original retry context', () => {
  const context = { id: 'original' };
  const result = classifySandboxDelivery(bridge({
    delivery, teardown: { status: 'failed', stage: 'teardown', reason: 'inspection failed', sandbox_context: { id: 'changed' } },
  }), context);
  assert.equal(result.inspection, 'success');
  assert.deepEqual(result.teardown, { status: 'failed', stage: 'teardown', reason: 'inspection failed', sandbox_context: context });
  assert.match(result.notification, /Sandbox teardown: failed/);
  assert.doesNotMatch(result.notification, /original/);
});

test('distinguishes partial deliveries and unobserved teardown from invalid inspection', () => {
  const partial = delivery.replace('inspection published', 'inspection incomplete').replace('agent-inspected applied', 'agent-inspected not applied');
  assert.equal(classifySandboxDelivery(bridge({ delivery: partial, teardown: { status: 'completed' } }), {}).inspection, 'partial');
  assert.equal(classifySandboxDelivery(bridge({ delivery }), {}).teardown.status, 'unobserved');
  assert.equal(classifySandboxDelivery('bad response', {}).inspection, 'error');
});
