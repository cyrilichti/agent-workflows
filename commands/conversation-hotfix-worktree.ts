import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

type Checkout = { path: string; commands: string; skills: string; remote: string };
const git = (root: string, ...args: string[]) => execFileSync('git', ['-C', root, ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }).trim();

function copyIgnoredWorkflow(source: Checkout, target: string) {
  const paths = ['agent-workflows.yaml'];
  if (source.commands.startsWith('.agents/')) {
    paths.push(...['commands', 'goals', 'providers', 'rules', 'skills', 'templates'].map(dir => '.agents/' + dir));
  } else {
    paths.push('skills');
  }
  const ignored = git(source.path, 'ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ...paths);
  for (const name of ignored.split('\0').filter(Boolean)) {
    const from = join(source.path, name);
    const to = join(target, name);
    if (existsSync(to) || !lstatSync(from).isFile() || relative(source.path, realpathSync(from)) !== name) continue;
    if (spawnSync('git', ['-C', target, 'check-ignore', '-q', '--', name]).status !== 0) continue;
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    copyFileSync(from, to);
  }
  if (!readFileSync(join(source.path, 'agent-workflows.yaml')).equals(readFileSync(join(target, 'agent-workflows.yaml'))) ||
      !existsSync(join(target, source.skills, 'hotfix/SKILL.md')) ||
      !existsSync(join(target, source.commands, 'work-new.ts')) || git(target, 'status', '--porcelain')) {
    throw new Error('Hotfix workflow files are missing or the worktree is dirty.');
  }
}

export function hotfixWorktreePath(root: string, identity: string) {
  return join(root, createHash('sha256').update(identity).digest('hex'));
}

export function verifyHotfixWorktree(source: Checkout, root: string, identity: string) {
  const path = hotfixWorktreePath(root, identity);
  const registered = git(source.path, 'worktree', 'list', '--porcelain', '-z').split('\0');
  if (!registered.includes('worktree ' + realpathSync(path)) || lstatSync(path).isSymbolicLink() ||
      git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir') !==
        git(source.path, 'rev-parse', '--path-format=absolute', '--git-common-dir')) {
    throw new Error('The saved Hotfix worktree does not match the project.');
  }
  return realpathSync(path);
}

export function prepareHotfixWorktree(source: Checkout, root: string, identity: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = hotfixWorktreePath(root, identity);
  if (!existsSync(path)) {
    const head = git(source.path, 'ls-remote', '--symref', source.remote, 'HEAD');
    const base = /^ref: refs\/heads\/([^\s]+)\s+HEAD/m.exec(head)?.[1];
    if (!base) throw new Error('The Hotfix remote has no default branch.');
    // Fetch its exact commit into the shared object store without updating the checkout.
    const sha = /^(\w{40,64})\s+HEAD$/m.exec(head)?.[1];
    if (!sha || !/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('The Hotfix remote has no default commit.');
    git(source.path, 'fetch', '--no-tags', source.remote, sha);
    git(source.path, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', path, sha);
  }
  const verified = verifyHotfixWorktree(source, root, identity);
  copyIgnoredWorkflow(source, verified);
  return verified;
}

export function hotfixPlanPath(worktree: string, path: string, installed: boolean) {
  const parent = installed ? '.agents/plans' : 'plans';
  const full = resolve(worktree, path);
  if (!full.startsWith(join(worktree, parent) + sep) || dirname(full) !== join(worktree, parent) ||
      !full.endsWith('.plan.md') || realpathSync(full) !== full) throw new Error('Invalid Hotfix plan path.');
  return full;
}

export function planRevision(path: string) {
  return readHotfixPlan(path).revision;
}

export function readHotfixPlan(path: string) {
  const contents = readFileSync(path);
  return { text: contents.toString('utf8'), revision: createHash('sha256').update(contents).digest('hex') };
}
