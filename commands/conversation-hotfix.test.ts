import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedText, matchesHotfixApproval, readHotfixCheckpoint } from './conversation-hotfix.ts';

test('validates continuation data and preserves the exact question', () => {
  const checkpoint = { stage: 'report', context: { project: 'shop', item: 'BUG-1' } };
  assert.deepEqual(readHotfixCheckpoint(checkpoint, 'What did you expect?'), {
    ...checkpoint, question: 'What did you expect?',
  });
  assert.throws(() => readHotfixCheckpoint({ stage: 'done' }, 'Which?'), /Invalid/);
  assert.throws(() => readHotfixCheckpoint({ stage: 'report', context: [] }, 'Which?'), /Invalid/);
  assert.throws(() => boundedText('éé', 3), /oversized/);
});

test('requires a reply with the exact approval code', () => {
  assert.ok(matchesHotfixApproval('  Ab123  ', 'ab123'));
  assert.ok(!matchesHotfixApproval('Do not start ab123', 'ab123'));
  assert.ok(!matchesHotfixApproval('ab122', 'ab123'));
});
