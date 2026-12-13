import assert from 'node:assert/strict';
import test from 'node:test';
import { findingStatus } from './review-resolution.ts';

test('marks only the exact finding and leaves sibling markers and line endings intact', () => {
  const marker = '<!-- agent-workflows-finding id="RF-001" head="abc" -->';
  const sibling = '<!-- agent-workflows-finding id="RF-001" head="def" -->';
  const status = findingStatus({ id: 'RF-001', head_sha: 'abc' });
  assert.equal(status.matches({ id: 1, body: sibling }), false);
  const original = [sibling, '', 'Other finding', '', marker].join('\r\n');
  const body = status.mark(original);
  assert.equal(body, original + '\r\n\r\n**Status** — Resolved');
  assert.equal(status.mark(body), body);
});
