import assert from 'node:assert/strict';
import test from 'node:test';
import { appendCorrectiveTodos, completeTodo, completedReviewFindings,
  selectNextTodo } from './work-todo-plan.ts';

test('recovers completed review findings and their exact source from the saved plan', () => {
  const plan = '# Fix\n\n## Steps\n\n1. ✓ Original work\n\n## Validation\n';
  const review = { workflow: 'inspect' as const, id: 'RF-001', head_sha: 'abc',
    finding: 'Severity: blocking\nSource review: 123\n\nProblem: fix ~~~~~ example',
    todo: 'Correct the review finding.' };
  const pending = appendCorrectiveTodos(plan, [review,
    { ...review, id: 'RF-002' }, { ...review, workflow: 'ready', id: 'RF-003' }]);
  assert.deepEqual(completedReviewFindings(pending), []);
  const completed = completeTodo(selectNextTodo(pending).content, 2);
  assert.deepEqual(completedReviewFindings(completed),
    [{ id: 'RF-001', head_sha: 'abc', source_review: '123' }]);
  assert.deepEqual(completedReviewFindings(completed.replaceAll('\n', '\r\n')),
    [{ id: 'RF-001', head_sha: 'abc', source_review: '123' }]);
  assert.deepEqual(completedReviewFindings(completed.replace('4. ○ ', '4. ✓ ')),
    [{ id: 'RF-001', head_sha: 'abc', source_review: '123' }]);
});
