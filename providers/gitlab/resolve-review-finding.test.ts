import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveReviewFinding } from './resolve-review-finding.ts';

const url = 'https://gitlab.example/acme/group/repo/-/merge_requests/7';
const finding = { id: 'RF-001', head_sha: 'abc' };
const marker = '<!-- agent-workflows-finding id="RF-001" head="abc" -->';

test('resolves the exact human discussion without touching another discussion', () => {
  const note = { id: 2, body: 'Human finding', resolvable: true, resolved: false };
  const discussion = { id: 'preserved-thread', notes: [note] };
  const activity = { discussions: [
    { id: 'other', notes: [{ ...note, id: 3 }] }, discussion,
  ] };
  let updates = 0;
  const write: NonNullable<Parameters<typeof resolveReviewFinding>[4]> =
    (_program, _headers, _host, path, input, method) => {
      updates++;
      assert.equal(path, 'projects/acme%2Fgroup%2Frepo/merge_requests/7/discussions/preserved-thread');
      assert.deepEqual(input, { resolved: true });
      assert.equal(method, 'PUT');
      note.resolved = true;
      return discussion;
    };
  resolveReviewFinding(url, 7, activity, { ...finding, source_review: '2' }, write);
  resolveReviewFinding(url, 7, activity, { ...finding, source_review: '2' }, write);
  assert.equal(updates, 1);
});

test('marks an unresolvable agent note and skips it on retry', () => {
  const note = { id: 2, body: marker, resolvable: false };
  const activity = { discussions: [{ id: 'thread', notes: [note] }] };
  let updates = 0;
  const write: NonNullable<Parameters<typeof resolveReviewFinding>[4]> =
    (_program, _headers, _host, path, input, method) => {
      updates++;
      assert.equal(path, 'projects/acme%2Fgroup%2Frepo/merge_requests/7/discussions/thread/notes/2');
      assert.equal(method, 'PUT');
      note.body = String(input.body);
      assert.equal(note.body, `${marker}\n\n**Status** — Resolved`);
      return note;
    };
  resolveReviewFinding(url, 7, activity, finding, write);
  resolveReviewFinding(url, 7, activity, finding, write);
  assert.equal(updates, 1);
});
