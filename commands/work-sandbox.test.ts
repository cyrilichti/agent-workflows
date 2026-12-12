import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSandbox } from './sandbox-create.ts';
import { teardown } from './sandbox-teardown.ts';
import { resumeBranch } from './work-resume.ts';
import { matchesDeliveryBranch, restoreSandboxPlan, sandboxBranch, saveSandboxPlan } from './work-sandbox.ts';

test('clean sandbox delivery resumes its state and source branch without changing the primary checkout', (t) => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'work-sandbox-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const project = join(directory, 'project');
  const remote = join(directory, 'remote');
  const sandboxDirectory = join(directory, 'sandboxes');
  mkdirSync(project);
  const gitAt = (root: string, ...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const git = (...args: string[]) => gitAt(project, ...args);
  git('init', '-b', 'legacy');
  git('config', 'user.name', 'Sandbox Test');
  git('config', 'user.email', 'sandbox@example.test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  git('init', '--bare', remote);
  writeFileSync(join(project, '.gitignore'), '.env\nplans/\n');
  writeFileSync(join(project, 'tracked'), 'original');
  git('add', '--all');
  git('commit', '-m', 'Initial state');
  git('remote', 'add', 'origin', remote);
  git('push', '-u', 'origin', 'legacy');
  const published = git('rev-parse', 'HEAD');
  writeFileSync(join(project, 'unpublished'), 'completed local delivery work');
  git('add', 'unpublished');
  git('commit', '-m', 'Complete work before a failed push');
  const local = git('rev-parse', 'HEAD');
  writeFileSync(join(project, 'tracked'), 'primary-only edit');
  writeFileSync(join(project, 'untracked'), 'primary-only file');
  writeFileSync(join(project, '.env'), 'LOCAL=1');
  const prepare = () => createSandbox({
    item_id: 'ticket', project_directory: project, dependency_directories: [],
    is_docker_enabled: false, copy_local_changes: false,
  }, undefined, sandboxDirectory);
  const first = prepare();
  assert.equal(first.status, 'prepared');
  const firstTree = first.sandbox_context!.repositories[0]!.worktree;
  assert.equal(gitAt(firstTree, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(firstTree, '.env'), 'utf8'), 'LOCAL=1');
  const reference = 'plans/delivery.plan.md';
  saveSandboxPlan(firstTree, reference, '1. ✓ Completed');
  assert.equal(teardown({ sandbox_context: first.sandbox_context }).status, 'completed');

  const second = prepare();
  assert.equal(second.status, 'prepared');
  const secondTree = second.sandbox_context!.repositories[0]!.worktree;
  restoreSandboxPlan(secondTree, reference);
  assert.equal(readFileSync(join(secondTree, reference), 'utf8'), '1. ✓ Completed');
  const branch = sandboxBranch(secondTree, 'legacy')!;
  resumeBranch('legacy', published, () => 'origin',
    (...args) => gitAt(secondTree, ...args), branch);
  assert.equal(gitAt(secondTree, 'branch', '--show-current'), branch);
  assert.equal(gitAt(secondTree, 'rev-parse', 'HEAD'), local);
  assert.equal(readFileSync(join(secondTree, 'unpublished'), 'utf8'), 'completed local delivery work');
  assert.equal(git('--git-dir', remote, 'rev-parse', 'refs/heads/legacy'), published);
  assert.ok(matchesDeliveryBranch(secondTree, branch, 'legacy'));
  assert.equal(git('branch', '--show-current'), 'legacy');
  assert.equal(readFileSync(join(project, 'tracked'), 'utf8'), 'primary-only edit');
  assert.equal(teardown({ sandbox_context: second.sandbox_context }).status, 'completed');
});
