import assert from 'node:assert/strict';
import test from 'node:test';
import { isReservedHotfixStatus, isReviewStatus, passingHotfixInspection, verifyMutation } from './conversation-hotfix-delivery.ts';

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

test('requires a passing inspection bound to the exact request and delivered head', () => {
  const head = 'a'.repeat(40);
  const delivery = { branch: 'fix/one', request_id: 7 };
  assert.deepEqual(passingHotfixInspection(delivery, 7, head, []), { request_id: 7, head });
  assert.throws(() => passingHotfixInspection(delivery, 8, head, []), /did not pass/);
  assert.throws(() => passingHotfixInspection(delivery, 7, head, undefined), /did not pass/);
  assert.throws(() => passingHotfixInspection(delivery, 7, head,
    [{ severity: 'blocking', head_sha: head }]), /did not pass/);
  assert.throws(() => passingHotfixInspection(delivery, 7, head,
    [{ severity: 'non-blocking', head_sha: 'b'.repeat(40) }]), /did not pass/);
});

test('requires a confirmed active state outside each provider’s scheduled selection', () => {
  assert.ok(isReservedHotfixStatus('linear', { name: 'In Progress', type: 'started' }, 'In Progress'));
  assert.ok(isReservedHotfixStatus('clickup', { status: 'Doing', type: 'custom' }, 'Doing'));
  assert.equal(isReservedHotfixStatus('clickup', { status: 'to do', type: 'custom' }, 'To do'), false);
  assert.equal(isReservedHotfixStatus('clickup', { status: 'in review', type: 'custom' }, 'In review'), false);
  assert.equal(isReservedHotfixStatus('linear', { name: 'Todo' }, 'In Progress'), false);
});
