import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { hotfixPlanPath, planRevision, prepareHotfixWorktree, verifyHotfixWorktree } from './conversation-hotfix-worktree.ts';

test('provisions a clean worktree at the remote default revision with only required local workflow files', t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-hotfix-worktree-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const main = join(root, 'main');
  const remote = join(root, 'remote');
  const quiet = { stdio: 'pipe' as const };
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], quiet).toString().trim();
  mkdirSync(main);
  git(main, 'init', '-b', 'main');
  git(main, 'config', 'user.name', 'Test');
  git(main, 'config', 'user.email', 'test@example.test');
  for (const dir of ['skills/hotfix', 'commands', 'plans']) mkdirSync(join(main, dir), { recursive: true });
  for (const [file, contents] of [['.gitignore', 'agent-workflows.yaml\n.env\nplans/*.plan.md\n'],
    ['skills/hotfix/SKILL.md', 'Hotfix'], ['commands/work-new.ts', 'Work'], ['plans/.gitkeep', ''], ['source.txt', 'Committed']]) {
    writeFileSync(join(main, file!), contents!);
  }
  git(main, 'add', '.');
  git(main, 'commit', '-m', 'Initial state');
  git(root, 'clone', '--bare', main, remote);
  git(main, 'remote', 'add', 'origin', remote);
  writeFileSync(join(main, 'agent-workflows.yaml'), 'item:\n  provider: linear');
  writeFileSync(join(main, 'source.txt'), 'Local tracked change');
  writeFileSync(join(main, '.env'), 'Never copied');
  writeFileSync(join(main, 'scratch.txt'), 'Local untracked file');
  const source = { path: git(main, 'rev-parse', '--show-toplevel'), commands: 'commands', skills: 'skills', remote: 'origin' };
  const path = prepareHotfixWorktree(source, join(root, 'worktrees'), 'test');
  assert.equal(verifyHotfixWorktree(source, join(root, 'worktrees'), 'test'), path);
  assert.equal(git(path, 'status', '--porcelain'), '');
  assert.equal(git(path, 'show', 'HEAD:source.txt'), 'Committed');
  assert.ok(existsSync(join(path, 'agent-workflows.yaml')));
  assert.ok(!existsSync(join(path, '.env')));
  assert.ok(!existsSync(join(path, 'scratch.txt')));
  const plan = join(path, 'plans', 'fix.plan.md');
  writeFileSync(plan, 'one');
  const revision = planRevision(hotfixPlanPath(path, 'plans/fix.plan.md', false));
  writeFileSync(plan, 'two');
  assert.notEqual(planRevision(plan), revision);
  assert.throws(() => hotfixPlanPath(path, '../bad.plan.md', false), /Invalid/);
});
