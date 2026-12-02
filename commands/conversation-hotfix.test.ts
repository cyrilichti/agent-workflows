import assert from 'node:assert/strict';
import test from 'node:test';
import { hotfixOrigin } from './conversation-hotfix.ts';

test('reuses an original request from the same thread', () => {
  assert.equal(hotfixOrigin('Current', '', undefined), 'Current');
  assert.equal(hotfixOrigin('Current', '<!-- event:Original -->\n\n### User\n\nFix the bug', 'Original'), 'Original');
  assert.throws(() => hotfixOrigin('Current', '', 'OtherThread'), /outside this thread/);
});
