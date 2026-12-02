import assert from 'node:assert/strict';
import test from 'node:test';
import { isReviewStatus, verifyMutation } from './conversation-hotfix-delivery.ts';

test('gates each write on its previous confirmed effects and rejects repeats', () => {
  const ticket = { id: 'B1', url: 'https://tickets.test/B1' };
  const draft = { ticket, plan: 'plans/fix.plan.md' };
  const approved = { ...draft, publishedPlan: true };
  assert.equal(verifyMutation('ticket', {}, false), 'ticket');
  assert.throws(() => verifyMutation('ticket', { ticket }, false), /already recorded/);
  assert.throws(() => verifyMutation('plan-publication', draft, false), /out of order/);
  assert.equal(verifyMutation('plan-publication', draft, true), 'plan-publication');
  assert.throws(() => verifyMutation('delivery', draft, true), /out of order/);
  assert.equal(verifyMutation('delivery', approved, true), 'delivery');
  assert.throws(() => verifyMutation('delivery', { ...approved, delivery: { branch: 'fix/one' } }, true), /already recorded/);
});

test('accepts review status from either item provider and rejects active and terminal states', () => {
  assert.ok(isReviewStatus({ name: 'In Review', type: 'started' }));
  assert.ok(isReviewStatus({ status: 'En revue', type: 'custom' }));
  assert.equal(isReviewStatus({ name: 'In Progress', type: 'started' }), false);
  assert.equal(isReviewStatus({ name: 'Done' }), false);
  assert.equal(isReviewStatus(null), false);
});
