import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, resolveBranch, selectCommit, linkedOpenRequest, requirePreviewStatus } from './resolve-preview.ts';

test('selects by ancestry, handles missing refs and prefers the published tip on divergence', () => {
  const root = mkdtempSync(join(tmpdir(), 'preview-git-'));
  try {
    git(root, 'init', '-b', 'main');
    git(root, 'config', 'user.email', 'test@example.com'); git(root, 'config', 'user.name', 'Test');
    git(root, 'commit', '--allow-empty', '-m', 'base'); const base = git(root, 'rev-parse', 'HEAD');
    git(root, 'commit', '--allow-empty', '-m', 'ahead'); const ahead = git(root, 'rev-parse', 'HEAD');
    for (const [local, remote, expected] of [[base, base, base], [base, ahead, ahead], [ahead, base, ahead], [undefined, ahead, ahead], [ahead, undefined, ahead]]) {
      assert.deepEqual(selectCommit(root, local, remote), { status: 'resolved', sha: expected });
    }
    git(root, 'checkout', '--detach', base); writeFileSync(join(root, 'other'), 'other'); git(root, 'add', '.'); git(root, 'commit', '-m', 'diverge');
    const other = git(root, 'rev-parse', 'HEAD');
    assert.deepEqual(selectCommit(root, ahead, other), { status: 'resolved', sha: other });
    assert.equal(resolveBranch(root, root, 'main').sha, ahead);
    assert.throws(() => resolveBranch(root, join(root, 'missing'), 'main'));
    assert.equal(git(root, 'rev-parse', 'HEAD'), other);
    assert.equal(git(root, 'rev-parse', 'main'), ahead);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('uses the single open backlink and reports missing or conflicting links', () => {
  const closed = { request_id: 1, state: 'closed' };
  const open = { request_id: 2, state: 'open' };
  assert.equal(linkedOpenRequest('ticket', [closed, open]), open);
  assert.throws(() => linkedOpenRequest('ticket', []), /no linked open request/);
  assert.throws(() => linkedOpenRequest('ticket', [closed]), /no linked open request/);
  assert.throws(
    () => linkedOpenRequest('ticket', [open, { request_id: 3, state: 'open' }]),
    /multiple linked open requests/,
  );
});

test('supports active and review statuses, rejects closed and backlog items', () => {
  for (const category of ['active', 'review']) requirePreviewStatus({closed:false}, {category, name:category});
  assert.throws(() => requirePreviewStatus({closed:false}, {category:'other', name:'Backlog'}));
  assert.throws(() => requirePreviewStatus({closed:true}, {category:'review', name:'Review'}));
});
