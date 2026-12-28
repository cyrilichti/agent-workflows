import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, resolveBranch, selectCommit, previewRequests, requirePreviewStatus } from './resolve-preview.ts';

test('selects by ancestry, handles missing refs and explicitly resolves divergence', () => {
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
    assert.equal(selectCommit(root, ahead, other).status, 'choice_required');
    assert.equal(selectCommit(root, ahead, other, other).sha, other);
    assert.equal(resolveBranch(root, root, 'main').sha, ahead);
    assert.throws(() => resolveBranch(root, join(root, 'missing'), 'main'));
    assert.equal(git(root, 'rev-parse', 'HEAD'), other);
    assert.equal(git(root, 'rev-parse', 'main'), ahead);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('only permits a linked open request and requires ambiguity resolution', () => {
  const item = { id: 'ticket' } as any;
  assert.throws(() => previewRequests(item, []));
  assert.throws(() => previewRequests(item, [{request_id: 1, state:'closed'}]));
  const requests = [{request_id: 1, state:'open'}, {request_id: 2, state:'open'}];
  assert.equal((previewRequests(item, requests) as any).status, 'choice_required');
  assert.equal((previewRequests(item, requests, 2) as any).request_id, 2);
  assert.throws(() => previewRequests(item, requests, 3));
});

test('supports active and review statuses, rejects closed and backlog items', () => {
  for (const category of ['active', 'review']) requirePreviewStatus({closed:false}, {category, name:category});
  assert.throws(() => requirePreviewStatus({closed:false}, {category:'other', name:'Backlog'}));
  assert.throws(() => requirePreviewStatus({closed:true}, {category:'review', name:'Review'}));
});
