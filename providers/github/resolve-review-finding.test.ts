import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveReviewFinding } from './resolve-review-finding.ts';

const url = 'https://github.com/acme/repo/pull/7';
const finding = { id: 'RF-001', head_sha: 'abc' };
const marker = '<!-- agent-workflows-finding id="RF-001" head="abc" -->';

test('resolves the thread of the exact human review reply and skips it after resolution', () => {
  const thread = { id: 'thread-1', isResolved: false, comments: { nodes: [{ id: 'root' }] } };
  const threads = () => [
    { ...thread, id: 'other', comments: { nodes: [{ id: 'other' }] } }, thread,
  ];
  const activity = {
    comments: [{ id: 1, node_id: 'root', body: 'Root' },
      { id: 2, node_id: 'reply', in_reply_to_id: 1, body: 'Human finding' }],
    reviews: [], issue_comments: [],
  };
  let mutations = 0;
  const write: NonNullable<Parameters<typeof resolveReviewFinding>[5]> =
    (_program, _headers, _host, path, input) => {
      mutations++;
      assert.equal(path, 'graphql');
      assert.deepEqual(input.variables, { thread: 'thread-1' });
      thread.isResolved = true;
      return { data: { resolveReviewThread: { thread } } };
    };
  resolveReviewFinding(url, 7, activity, { ...finding, source_review: '2' }, threads, write);
  resolveReviewFinding(url, 7, activity, { ...finding, source_review: '2' }, threads, write);
  assert.equal(mutations, 1);
});

test('updates just the matching marker in an existing review summary', () => {
  const sibling = '<!-- agent-workflows-finding id="RF-002" head="abc" -->';
  const review = { id: 3, body: `${marker}\n\nFinding one\n\n${sibling}\n\nFinding two` };
  const activity = { comments: [], reviews: [review], issue_comments: [] };
  let mutations = 0;
  resolveReviewFinding(url, 7, activity, finding, () => [], (_cli, _headers, _host, path, input, method) => {
    mutations++;
    assert.equal(path, 'repos/acme/repo/pulls/7/reviews/3');
    assert.equal(method, 'PUT');
    assert.equal(input.body, `${marker}\n\n**Status** — Resolved\n\nFinding one\n\n${sibling}\n\nFinding two`);
    return { id: 3, body: input.body };
  });
  assert.equal(mutations, 1);
});

test('adds a linked status for a human comment without a review thread', () => {
  const issues = [{ id: 2, body: 'Human finding' }];
  const activity = { comments: [], reviews: [], issue_comments: issues };
  const human = { ...finding, source_review: '2' };
  let mutations = 0;
  const write: NonNullable<Parameters<typeof resolveReviewFinding>[5]> =
    (_cli, _headers, _host, path, input) => {
      mutations++;
      assert.equal(path, 'repos/acme/repo/issues/7/comments');
      assert.match(String(input.body), /#issuecomment-2\) — Resolved/);
      const reply = { id: 3, body: String(input.body) };
      issues.push(reply);
      return reply;
    };
  resolveReviewFinding(url, 7, activity, human, () => [], write);
  resolveReviewFinding(url, 7, activity, human, () => [], write);
  assert.equal(mutations, 1);
});

test('rejects a thread mutation whose response still reports it open', () => {
  const thread = { id: 'thread-1', isResolved: false, comments: { nodes: [{ id: 'root' }] } };
  const activity = {
    comments: [{ id: 1, node_id: 'root', body: marker }], reviews: [], issue_comments: [],
  };
  assert.throws(() => resolveReviewFinding(url, 7, activity, finding, () => [thread],
    () => ({ data: { resolveReviewThread: { thread } } })),
  /did not confirm thread resolution/);
});
