import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPlanComment } from './publish-item-plan.ts';

test('formats the plan without changing its Markdown content', () => {
  const marker = 'approved:\n\n';
  const content = '# Plan\n\n```sh\nrun\n```\n';
  assert.equal(formatPlanComment(marker, content), marker + '````markdown\n' + content + '\n````');
});
