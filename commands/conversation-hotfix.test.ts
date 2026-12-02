import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedText, readHotfixCheckpoint } from './conversation-hotfix.ts';

test('validates continuation data and preserves the exact question', () => {
  const checkpoint = { stage: 'report', context: { project: 'shop', item: 'BUG-1' } };
  assert.deepEqual(readHotfixCheckpoint(checkpoint, 'What did you expect?'), {
    ...checkpoint, question: 'What did you expect?',
  });
  assert.throws(() => readHotfixCheckpoint({ stage: 'done' }, 'Which?'), /Invalid/);
  assert.throws(() => readHotfixCheckpoint({ stage: 'report', context: [] }, 'Which?'), /Invalid/);
  assert.throws(() => boundedText('éé', 3), /oversized/);
});
