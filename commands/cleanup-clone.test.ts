import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { branchClone, branchEligibility, branches, configuredClones, remoteDefault, remoteTip,
  removeExtraWorktrees, removeLocalBranch, removeRemoteBranch, resetPrimaryCheckout } from './cleanup-clone.ts';
import type { CleanupRepository } from './cleanup-remote.ts';

const source: CleanupRepository = { provider: 'github', host: 'github.com', repository: 'example/repo' };

function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cleanup-branches-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'remote');
  const path = join(root, 'clone');
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  git('init', '--bare', '-b', 'develop', remote);
  git('clone', remote, path);
  const local = (...args: string[]) => git('-C', path, ...args);
  local('config', 'user.name', 'Cleanup Test');
  local('config', 'user.email', 'test@example.com');
  local('commit', '--allow-empty', '-m', 'Initial');
  local('push', '-u', 'origin', 'develop');
  local('switch', '-c', 'ticket');
  writeFileSync(join(path, 'change'), 'content');
  local('add', 'change');
  local('commit', '-m', 'Delivery');
  local('push', '-u', 'origin', 'ticket');
  const clone = { path, remote: 'origin', pushUrl: remote };
  const branch = branches(path).find(branch => branch.name === 'ticket')!;
  return { root, git, local, clone, branch };
}

test('uses the verified current remote tip and rejects a ref that changes before deletion', t => {
  const f = fixture(t);
  const old = remoteTip(f.clone, 'ticket')!;
  const develop = f.local('rev-parse', 'develop');
  assert.equal(remoteDefault(f.clone), 'develop');
  f.git('--git-dir', f.clone.pushUrl, 'update-ref', 'refs/heads/ticket', develop);
  assert.throws(() => removeRemoteBranch(f.clone, 'ticket', old), /stale info|rejected/);
  assert.equal(remoteTip(f.clone, 'ticket'), develop);
  removeRemoteBranch(f.clone, 'ticket', develop);
  assert.equal(remoteTip(f.clone, 'ticket'), undefined);
});

test('excludes neighboring repositories and uses only the true configured primary', t => {
  const f = fixture(t);
  const linked = join(f.root, 'linked');
  f.local('worktree', 'add', '--detach', linked);
  f.git('init', '-q', '-b', 'main', join(f.root, 'sibling'));
  assert.deepEqual(configuredClones([linked]), []);
  assert.deepEqual(configuredClones([linked, f.clone.path]), [f.clone.path]);
});

test('requires a single matching fetch and push repository', t => {
  const f = fixture(t);
  f.local('remote', 'set-url', 'origin', 'git@github.com:example/repo.git');
  assert.deepEqual(branchClone(f.clone.path, 'ticket', 'gitlab').source, source);
  f.local('remote', 'set-url', '--push', 'origin', 'https://github.com/example/wrong');
  assert.throws(() => branchClone(f.clone.path, 'ticket', 'github'), /matching fetch and push/);
});

test('applies the grace period only after verifying the remote and preserves protected branches', t => {
  const f = fixture(t);
  const options = { primary: false, closed: false, open: false, defaultBranch: 'develop',
    now: f.branch.timestamp + 300_000 };
  assert.equal(branchEligibility(f.clone, source, f.branch, options, () => []).eligible, false);
  assert.equal(branchEligibility(f.clone, source, f.branch, { ...options, primary: true }, () => []).eligible, true);
  assert.equal(branchEligibility(f.clone, source, f.branch, options, () => ['closed', 'open']).eligible, false);
  assert.equal(branchEligibility(f.clone, source, f.branch, options, () => ['closed']).remote, 'removed');
  assert.equal(branchEligibility(f.clone, source, f.branch, { ...options, now: options.now - 1000 }).eligible, false);
  assert.equal(branchEligibility(f.clone, source, f.branch, options).eligible, true);
  assert.equal(branchEligibility(f.clone, source, f.branch, {
    ...options, closed: true, now: f.branch.timestamp + 60_000,
  }).eligible, true);
  for (const name of ['main', 'master', 'develop']) {
    assert.equal(branchEligibility(f.clone, source, { ...f.branch, name }, options).eligible, false);
  }
  assert.throws(() => branchEligibility({ ...f.clone, pushUrl: join(f.root, 'inaccessible') }, source,
    f.branch, options), /repository/);
});

test('retains a dirty attached worktree and removes it before its branch once clean', t => {
  const f = fixture(t);
  const linked = join(f.root, 'attached');
  f.local('switch', 'develop');
  f.local('worktree', 'add', linked, 'ticket');
  const untracked = join(linked, 'untracked.txt');
  writeFileSync(untracked, 'keep');
  assert.equal(removeExtraWorktrees(f.clone.path, f.branch), false);
  assert.equal(removeLocalBranch(f.clone.path, f.branch), false);
  assert.equal(existsSync(untracked), true);
  rmSync(untracked);
  assert.equal(removeExtraWorktrees(f.clone.path, f.branch), true);
  assert.equal(existsSync(linked), false);
  assert.equal(removeLocalBranch(f.clone.path, f.branch), true);
  assert.equal(f.local('branch', '--list', 'ticket'), '');
});

test('accepts explicit detached checkout evidence and retains a SHA-only worktree', t => {
  const f = fixture(t);
  const linked = join(f.root, 'explicit');
  const ambiguous = join(f.root, 'ambiguous');
  f.local('branch', 'other', 'ticket');
  f.local('worktree', 'add', '--detach', linked, 'develop');
  f.git('-C', linked, 'switch', '--detach', 'ticket');
  f.local('worktree', 'add', '--detach', ambiguous, f.branch.sha);
  assert.equal(removeExtraWorktrees(f.clone.path, f.branch), true);
  assert.equal(existsSync(linked), false);
  assert.equal(existsSync(ambiguous), true);
});

test('resets the dirty primary checkout after a young closed branch and updates the actual default', t => {
  const f = fixture(t);
  const remoteCheckout = join(f.root, 'updater');
  f.git('clone', f.clone.pushUrl, remoteCheckout);
  f.git('-C', remoteCheckout, '-c', 'user.name=Other', '-c', 'user.email=test@example.com',
    'commit', '--allow-empty', '-m', 'Advance develop');
  f.git('-C', remoteCheckout, 'push', 'origin', 'develop');
  const latest = f.git('-C', remoteCheckout, 'rev-parse', 'HEAD');
  writeFileSync(join(f.clone.path, 'change'), 'dirty tracked change');
  writeFileSync(join(f.clone.path, 'untracked.txt'), 'dirty untracked change');
  const options = { primary: true, closed: false, open: false, defaultBranch: 'develop',
    now: f.branch.timestamp + 60_000 };
  assert.equal(branchEligibility(f.clone, source, f.branch, options, () => ['closed']).eligible, true);
  assert.equal(resetPrimaryCheckout(f.clone, f.branch, 'develop'), true);
  assert.equal(f.local('branch', '--show-current'), 'develop');
  assert.equal(f.local('rev-parse', 'HEAD'), latest);
  assert.equal(f.local('status', '--porcelain'), '');
  assert.equal(f.local('branch', '--list', 'ticket'), '');
  assert.equal(remoteTip(f.clone, 'ticket'), undefined);
});

test('preserves primary changes and branch if the default is occupied', t => {
  const f = fixture(t);
  f.local('worktree', 'add', join(f.root, 'default'), 'develop');
  writeFileSync(join(f.clone.path, 'change'), 'dirty tracked change');
  assert.throws(() => resetPrimaryCheckout(f.clone, f.branch, 'develop'), /another worktree/);
  assert.equal(f.local('branch', '--show-current'), 'ticket');
  assert.match(f.local('status', '--porcelain'), /M change/);
});

test('keeps the previous branch ref when pull fails after switching', t => {
  const f = fixture(t);
  const hook = join(f.clone.path, '.git', 'hooks', 'post-checkout');
  writeFileSync(hook, '#!/bin/sh\nmv ../remote ../offline\n', { mode: 0o755 });
  assert.throws(() => resetPrimaryCheckout(f.clone, f.branch, 'develop'));
  assert.equal(f.local('rev-parse', 'ticket'), f.branch.sha);
});
