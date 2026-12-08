import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { cleanupBranches, discoverLocalRepositories, findCleanupClone, remoteDefault, remoteTip, removeRemoteBranch } from './cleanup-clone.ts';
import type { CleanupDelivery } from './cleanup-remote.ts';

const delivery: CleanupDelivery = { provider: 'gitlab', host: 'gitlab.example.com',
  repository: 'equipe/facturation', request: '', branch: 'ticket', target: 'main',
  defaultBranch: 'main', sha: 'f'.repeat(40) };

test('finds a neighboring clone by its remote and groups linked worktrees', t => {
  const root = mkdtempSync(join(tmpdir(), 'cleanup-clone-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  for (const [name, url] of [
    ['starter', 'https://gitlab.example.com/autre/facturation'],
    ['billing', 'git@gitlab.example.com:equipe/facturation.git'],
  ] as const) {
    git('init', '-q', '-b', 'main', name);
    git('-C', name, 'remote', 'add', 'origin', url);
  }
  git('-C', 'billing', '-c', 'user.name=Test', '-c', 'user.email=test@example.com',
    'commit', '--allow-empty', '-qm', 'initial');
  git('-C', 'billing', 'worktree', 'add', '--detach', join(root, 'linked'));
  const paths = () => discoverLocalRepositories([join(root, 'starter')]);
  assert.equal(findCleanupClone(delivery, paths()).path, paths().find(path => path.endsWith('/billing')));
  git('-C', 'starter', 'remote', 'set-url', 'origin', 'https://gitlab.example.com/equipe/facturation');
  assert.throws(() => findCleanupClone(delivery, paths()), /Multiple local clones/);
  git('-C', 'starter', 'remote', 'set-url', '--push', 'origin', 'https://gitlab.example.com/ailleurs/facturation');
  assert.throws(() => findCleanupClone(delivery, paths()), /single matching fetch and push/);
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'cleanup-branches-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'remote');
  const path = join(root, 'clone');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '--bare', '-b', 'main', remote);
  git('clone', remote, path);
  const local = (...args: string[]) => git('-C', path, ...args);
  local('config', 'user.name', 'Cleanup Test');
  local('config', 'user.email', 'test@example.com');
  local('commit', '--allow-empty', '-m', 'Initial');
  local('push', '-u', 'origin', 'main');
  local('switch', '-c', 'ticket');
  writeFileSync(join(path, 'change'), 'content');
  local('add', 'change');
  local('commit', '-m', 'Delivery');
  local('push', '-u', 'origin', 'ticket');
  const sha = local('rev-parse', 'HEAD');
  local('switch', 'main');
  local('merge', '--squash', 'ticket');
  local('commit', '-m', 'Squashed');
  local('push', 'origin', 'main');
  local('switch', 'ticket');
  const clone = { path, remote: 'origin', pushUrl: remote };
  const delivery: CleanupDelivery = { provider: 'github', host: 'github.com', repository: 'example/repo',
    defaultBranch: 'main', target: 'main', branch: 'ticket', sha, request: '' };
  return { root, git, local, clone, delivery, run: () => cleanupBranches(clone, delivery) };
}

function humanRevision(f: ReturnType<typeof fixture>) {
  const workstation = join(f.root, 'workstation');
  f.git('clone', f.clone.pushUrl, workstation);
  const human = (...args: string[]) => f.git('-C', workstation, ...args);
  human('config', 'user.name', 'Human');
  human('config', 'user.email', 'human@example.com');
  human('switch', '--track', 'origin/ticket');
  writeFileSync(join(workstation, 'revision'), 'human revision');
  human('add', 'revision');
  human('commit', '-m', 'Human revision');
  f.delivery.sha = human('rev-parse', 'HEAD');
  human('push', 'origin', 'ticket');
  human('switch', 'main');
  human('merge', '--squash', 'ticket');
  human('commit', '-m', 'Deliver human revision');
  human('push', 'origin', 'main');
}

test('cleans an older local branch after a human revision missing from the orchestrator clone', t => {
  const f = fixture(t);
  const previous = f.local('rev-parse', 'ticket');
  humanRevision(f);
  assert.throws(() => f.local('cat-file', '-e', f.delivery.sha));
  assert.equal(f.local('rev-parse', 'ticket'), previous);

  assert.deepEqual(f.run(), { local: 'removed', remote: 'removed' });

  assert.equal(f.local('branch', '--show-current'), 'main');
  assert.equal(f.local('show', 'HEAD:revision'), 'human revision');
  assert.equal(f.local('branch', '--list', 'ticket'), '');
  assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
});

for (const history of ['additional', 'divergent'] as const) {
  test(`preserves ${history} local commits and still removes the delivered remote branch`, t => {
    const f = fixture(t);
    if (history === 'divergent') f.local('reset', '--hard', 'main');
    f.local('commit', '--allow-empty', '-m', 'Unpublished local work');
    const unpublished = f.local('rev-parse', 'ticket');

    const outcome = f.run();

    assert.equal(outcome.local, 'blocked');
    assert.equal(outcome.remote, 'removed');
    assert.match(outcome.reason!, /delivered|ancestor/);
    assert.equal(f.local('rev-parse', 'ticket'), unpublished);
    assert.equal(f.local('branch', '--show-current'), 'ticket');
    assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
  });
}

test('preserves the local branch when delivered history cannot be retrieved', t => {
  const f = fixture(t);
  const previous = f.local('rev-parse', 'ticket');
  f.local('push', 'origin', ':ticket');
  f.delivery.sha = 'f'.repeat(40);

  const outcome = f.run();

  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'absent');
  assert.ok(outcome.reason);
  assert.equal(f.local('rev-parse', 'ticket'), previous);
});

test('preserves a local branch when shallow history cannot prove ancestry', t => {
  const f = fixture(t);
  const previous = f.local('rev-parse', 'ticket');
  humanRevision(f);
  const shallow = join(f.root, 'shallow');
  f.git('clone', '--depth=1', '--branch', 'ticket', `file://${f.clone.pushUrl}`, shallow);
  const local = (...args: string[]) => f.git('-C', shallow, ...args);
  local('fetch', '--depth=1', 'origin', previous);
  local('reset', '--hard', previous);
  assert.throws(() => local('merge-base', '--is-ancestor', previous, f.delivery.sha));

  const outcome = cleanupBranches({ ...f.clone, path: shallow,
    pushUrl: local('remote', 'get-url', '--push', 'origin') }, f.delivery);

  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.match(outcome.reason!, /delivered|ancestor/);
  assert.equal(local('rev-parse', 'ticket'), previous);
});

test('preserves a local ref changed while switching to the default branch', t => {
  const f = fixture(t);
  f.local('commit', '--allow-empty', '-m', 'Unpublished concurrent work');
  const unpublished = f.local('rev-parse', 'HEAD');
  f.local('reset', '--hard', f.delivery.sha);
  writeFileSync(join(f.clone.path, '.git/hooks/post-checkout'),
    `#!/bin/sh\ngit update-ref refs/heads/ticket ${unpublished} ${f.delivery.sha}\n`, { mode: 0o755 });

  const outcome = f.run();

  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.equal(f.local('rev-parse', 'ticket'), unpublished);
});

test('reports both failures when local work is unpublished and the remote branch has moved', t => {
  const f = fixture(t);
  f.local('commit', '--allow-empty', '-m', 'Unpublished local work');
  const unpublished = f.local('rev-parse', 'HEAD');
  const movedRemote = f.local('rev-parse', 'main');
  f.git('--git-dir', f.clone.pushUrl, 'update-ref', 'refs/heads/ticket', movedRemote);

  const outcome = f.run();

  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'blocked');
  assert.match(outcome.reason!, /delivered|ancestor/);
  assert.match(outcome.reason!, /stale info|rejected/);
  assert.equal(f.local('rev-parse', 'ticket'), unpublished);
  assert.match(f.local('ls-remote', 'origin', 'refs/heads/ticket'), new RegExp(movedRemote));
});

test('a changed push destination prevents both local and remote cleanup', t => {
  const f = fixture(t);
  f.local('remote', 'set-url', '--push', 'origin', join(f.root, 'other'));

  const outcome = f.run();

  assert.equal(outcome.local, 'not attempted');
  assert.equal(outcome.remote, 'not attempted');
  assert.match(outcome.reason!, /destination changed/);
  assert.equal(f.local('rev-parse', 'ticket'), f.delivery.sha);
  assert.match(f.local('ls-remote', 'origin', 'refs/heads/ticket'), new RegExp(f.delivery.sha));
});

test('switches the clean clone to the default branch, pulls and removes the local ref first', t => {
  const f = fixture(t);
  const latest = f.local('rev-parse', 'main');
  f.local('branch', '-f', 'main', 'main~1');
  f.git('clone', f.clone.pushUrl, join(f.root, 'workstation'));
  f.git('-C', 'workstation', 'switch', '--track', 'origin/ticket');
  writeFileSync(join(f.clone.path, '.git/hooks/pre-push'),
    '#!/bin/sh\n! git show-ref --verify --quiet refs/heads/ticket\n', { mode: 0o755 });
  assert.deepEqual(f.run(), { local: 'removed', remote: 'removed' });
  assert.equal(f.local('branch', '--show-current'), 'main');
  assert.equal(f.local('rev-parse', 'HEAD'), latest);
  assert.equal(f.git('-C', 'workstation', 'rev-parse', 'HEAD'), f.delivery.sha);
  assert.deepEqual(f.run(), { local: 'absent', remote: 'absent' });
});

test('preserves a dirty checkout while cleaning the delivered remote branch', t => {
  const f = fixture(t);
  writeFileSync(join(f.clone.path, 'temp'), 'untracked');
  const outcome = f.run();
  assert.match(outcome.reason!, /uncommitted/);
  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.equal(f.local('rev-parse', 'ticket'), f.delivery.sha);
  assert.equal(f.local('status', '--porcelain'), '?? temp');
  assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
});

test('preserves a branch checked out in another worktree while cleaning the remote branch', t => {
  const f = fixture(t);
  f.local('switch', 'main');
  f.local('worktree', 'add', join(f.root, 'linked'), 'ticket');
  const outcome = f.run();
  assert.match(outcome.reason!, /another worktree/);
  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.equal(f.local('rev-parse', 'ticket'), f.delivery.sha);
  assert.equal(f.git('-C', join(f.root, 'linked'), 'branch', '--show-current'), 'ticket');
  assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
});

test('a last-minute new remote commit is rejected by the lease', t => {
  const f = fixture(t);
  writeFileSync(join(f.clone.path, '.git/hooks/pre-push'),
    `#!/bin/sh\ngit --git-dir="$2" update-ref refs/heads/ticket ${f.local('rev-parse', 'main')}\n`,
    { mode: 0o755 });
  const run = f.run();
  assert.equal(run.local, 'removed');
  assert.equal(run.remote, 'blocked');
  assert.match(f.local('ls-remote', 'origin', 'refs/heads/ticket'), new RegExp(f.local('rev-parse', 'main')));
});

test('removes the remote branch when the local branch is already absent', t => {
  const f = fixture(t);
  f.local('switch', 'main');
  f.local('branch', '-D', 'ticket');
  assert.deepEqual(f.run(), { local: 'absent', remote: 'removed' });
});

test('preserves the delivery branch during a paused rebase with detached HEAD', t => {
  const f = fixture(t);
  f.local('switch', 'main');
  writeFileSync(join(f.clone.path, 'change'), 'conflicting content');
  f.local('commit', '-am', 'Conflicting change');
  f.local('switch', 'ticket');
  assert.throws(() => f.local('rebase', '--onto', 'main', 'ticket~1'));
  assert.equal(f.local('branch', '--show-current'), '');
  const outcome = f.run();
  assert.match(outcome.reason!, /in-progress rebase or bisect/);
  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.equal(f.local('rev-parse', 'ticket'), f.delivery.sha);
  assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
});

test('restores the delivery checkout when the default branch cannot fast-forward', t => {
  const f = fixture(t);
  f.local('branch', '-f', 'main', 'ticket');
  const outcome = f.run();
  assert.match(outcome.reason!, /fast-forward/);
  assert.equal(outcome.local, 'blocked');
  assert.equal(outcome.remote, 'removed');
  assert.equal(f.local('branch', '--show-current'), 'ticket');
  assert.equal(f.local('rev-parse', 'ticket'), f.delivery.sha);
  f.local('branch', '-f', 'main', 'main~1');
  assert.equal(f.local('ls-remote', 'origin', 'refs/heads/ticket'), '');
  assert.deepEqual(f.run(), { local: 'removed', remote: 'absent' });
});

test('uses the verified current remote tip and rejects a ref that changes before deletion', t => {
  const f = fixture(t);
  const old = remoteTip(f.clone, 'ticket')!;
  const main = f.local('rev-parse', 'main');
  assert.equal(remoteDefault(f.clone), 'main');
  f.git('--git-dir', f.clone.pushUrl, 'update-ref', 'refs/heads/ticket', main);
  assert.throws(() => removeRemoteBranch(f.clone, 'ticket', old), /stale info|rejected/);
  assert.equal(remoteTip(f.clone, 'ticket'), main);
  removeRemoteBranch(f.clone, 'ticket', main);
  assert.equal(remoteTip(f.clone, 'ticket'), undefined);
});
