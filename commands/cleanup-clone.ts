import { cleanupTimeout } from './cleanup-budget.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { branchRequests, sourceKey, type CleanupRepository } from './cleanup-remote.ts';
import { configuredPaths, inspectConfigured } from './resolve-local-project-directory.ts';
import { isSandboxWorktree } from './cleanup-sandbox.ts';

export type CleanupEndpoint = { path: string; pushUrl: string };

export function runGit(path: string, args: string[], missingStatus?: number): string | undefined {
  const result = spawnSync('git', args, {
    cwd: path, encoding: 'utf8', timeout: cleanupTimeout(25_000), killSignal: 'SIGKILL',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.status === missingStatus) return undefined;
    throw new Error(result.stderr.trim() || `Git ${args[0]} failed.`);
  }
  return result.stdout.trimEnd();
}

export function protectedBranch(branch: string, defaultBranch: string): boolean {
  return branch === defaultBranch || branch === 'main' || branch === 'master';
}

export function remoteDefault({ path, pushUrl }: CleanupEndpoint): string {
  const head = runGit(path, ['ls-remote', '--symref', '--', pushUrl, 'HEAD']);
  const branch = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(head ?? '')?.[1];
  if (!branch) throw new Error('Cannot verify the remote default branch.');
  return branch;
}

export function remoteTip({ path, pushUrl }: CleanupEndpoint, branch: string): string | undefined {
  const ref = `refs/heads/${branch}`;
  runGit(path, ['check-ref-format', ref]);
  const result = runGit(path, ['ls-remote', '--exit-code', '--refs', '--', pushUrl, ref], 2);
  if (result === undefined) return;
  const [sha, returnedRef] = result.split('\t');
  if (!/^[0-9a-f]{40,64}$/.test(sha ?? '') || ref !== returnedRef) {
    throw new Error('Cannot verify the remote branch tip.');
  }
  return sha;
}

export function removeRemoteBranch(endpoint: CleanupEndpoint, branch: string, currentTip: string): void {
  const ref = `refs/heads/${branch}`;
  runGit(endpoint.path, ['push', `--force-with-lease=${ref}:${currentTip}`, '--', endpoint.pushUrl, `:${ref}`]);
}

export type LocalBranch = { name: string; sha: string; timestamp: number };
export type Worktree = { path: string; branch: string | undefined; head: string | undefined; locked: boolean; prunable: boolean };

export function worktrees(path: string): Worktree[] {
  return runGit(path, ['worktree', 'list', '--porcelain', '-z'])!.split('\0\0').flatMap(entry => {
    const fields = entry.split('\0');
    const root = fields[0]?.match(/^worktree (.*)$/s)?.[1];
    if (!root) return [];
    return [{
      path: root,
      branch: fields.find(field => field.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length),
      head: fields.find(field => field.startsWith('HEAD '))?.slice('HEAD '.length),
      locked: fields.some(field => /^locked(?: |$)/.test(field)),
      prunable: fields.some(field => /^prunable(?: |$)/.test(field)),
    }];
  });
}

export function configuredClones(paths = configuredPaths()): string[] {
  const { repositories, incomplete } = inspectConfigured(paths);
  if (incomplete) throw new Error('Configured clone discovery is incomplete.');
  const clones = new Map<string, string>();
  for (const path of repositories) {
    const common = realpathSync(resolve(path, runGit(path, ['rev-parse', '--git-common-dir'])!));
    const first = worktrees(path)[0];
    if (first && existsSync(first.path) && realpathSync(first.path) === path) clones.set(common, path);
  }
  return [...clones.values()];
}

export function branches(path: string): LocalBranch[] {
  const refs = runGit(path, ['for-each-ref', '--format=%(refname:lstrip=2)%09%(objectname)%09%(committerdate:unix)', 'refs/heads/'])!;
  return refs.split('\n').filter(Boolean).map(line => {
    const [name, sha, date] = line.split('\t');
    if (!name || !/^[0-9a-f]{40,64}$/.test(sha ?? '') || !date || !Number.isFinite(Number(date))) {
      throw new Error('Cannot verify a local branch and its commit date.');
    }
    return { name, sha: sha!, timestamp: Number(date) * 1000 };
  });
}

function remoteRepository(value: string, version: CleanupRepository['provider']): CleanupRepository {
  const scp = /^(?:[^@/:]+@)?([^:/]+):([^/].*)$/.exec(value);
  const url = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : value);
  const repository = url.pathname.replace(/^\//, '').replace(/\/$/, '').replace(/\.git$/, '');
  if (!['https:', 'ssh:'].includes(url.protocol) || url.password || url.search || url.hash ||
      !/^[\w.-]+(?:\/[\w.-]+)+$/.test(repository)) {
    throw new Error('Cannot verify the clone repository.');
  }
  const provider = url.hostname === 'github.com' ? 'github' : url.hostname === 'gitlab.com' ? 'gitlab' : version;
  return { provider, host: url.protocol === 'ssh:' ? url.hostname : url.host, repository };
}

export function branchClone(path: string, branch: string, version: CleanupRepository['provider']):
  { clone: CleanupEndpoint; source: CleanupRepository } {
  const config = (key: string) => runGit(path, ['config', '--get', key], 1);
  const remotes = runGit(path, ['remote'])!.split('\n').filter(Boolean);
  const remote = config(`branch.${branch}.pushRemote`) || config('remote.pushDefault') ||
    config(`branch.${branch}.remote`) || (remotes.length === 1 ? remotes[0] : undefined);
  if (!remote || !remotes.includes(remote)) throw new Error('Cannot identify the branch push remote.');
  const pushUrl = runGit(path, ['remote', 'get-url', '--push', '--all', remote])!;
  if (pushUrl.includes('\n')) throw new Error('Cannot verify a single push destination.');
  const source = remoteRepository(pushUrl, version);
  const fetchUrl = runGit(path, ['remote', 'get-url', remote])!;
  if (sourceKey(remoteRepository(fetchUrl, version), branch) !== sourceKey(source, branch)) {
    throw new Error('Cannot verify a matching fetch and push destination.');
  }
  return { clone: { path, pushUrl }, source };
}

export function branchEligibility(
  clone: CleanupEndpoint,
  source: CleanupRepository,
  branch: LocalBranch,
  options: { primary: boolean; closed: boolean; open: boolean; now: number; defaultBranch: string; rememberClosed?: () => void },
  requests = branchRequests,
): { eligible: boolean; remote: 'removed' | 'absent' | 'retained' } {
  const { name, timestamp } = branch;
  if (protectedBranch(name, options.defaultBranch) || options.open) {
    return { eligible: false, remote: 'retained' };
  }

  const tip = remoteTip(clone, name);
  const oldEnough = options.now - timestamp >= 300_000;
  if (tip === undefined) return { eligible: options.closed || oldEnough, remote: 'absent' };
  const states = requests(source, name);
  if (states.includes('open')) return { eligible: false, remote: 'retained' };
  if (options.closed || states.includes('closed') || states.includes('merged')) {
    if (protectedBranch(name, remoteDefault(clone))) return { eligible: false, remote: 'retained' };
    options.rememberClosed?.();
    removeRemoteBranch(clone, name, tip);
    return { eligible: true, remote: 'removed' };
  }
  return { eligible: options.primary && oldEnough, remote: 'retained' };
}

export function removeLocalBranch(path: string, branch: LocalBranch): boolean {
  for (const worktree of worktrees(path)) {
    if (worktree.branch === branch.name ||
        (!worktree.branch && worktree.head && existsSync(worktree.path) && gitOperation(worktree.path))) return false;
  }
  runGit(path, ['update-ref', '--no-deref', '-d', `refs/heads/${branch.name}`, branch.sha]);
  return true;
}

export function gitOperation(path: string): boolean {
  const gitDir = runGit(path, ['rev-parse', '--absolute-git-dir'])!;
  return ['rebase-apply', 'rebase-merge', 'BISECT_START', 'MERGE_HEAD', 'CHERRY_PICK_HEAD',
    'REVERT_HEAD', 'sequencer'].some(name => existsSync(join(gitDir, name)));
}

function linkedDetached(worktree: Worktree, branch: LocalBranch): boolean {
  if (worktree.branch || worktree.head !== branch.sha || !existsSync(worktree.path)) return false;
  const checkout = runGit(worktree.path, ['reflog', 'show', '-1', '--format=%gs', 'HEAD']);
  const target = /^checkout: moving from .+ to (.+)$/.exec(checkout ?? '')?.[1];
  return target === branch.name || target === `refs/heads/${branch.name}`;
}

export function removeExtraWorktrees(path: string, branch: LocalBranch): boolean {
  let blocked = false;
  for (const worktree of worktrees(path).slice(1)) {
    const managed = isSandboxWorktree(worktree.path);
    if (worktree.branch !== branch.name && (managed || !linkedDetached(worktree, branch))) continue;
    if (managed || worktree.locked || worktree.prunable ||
        gitOperation(worktree.path) || runGit(worktree.path, ['status', '--porcelain', '--untracked-files=normal'])) {
      blocked = true;
      continue;
    }
    runGit(path, ['worktree', 'remove', '--', worktree.path]);
  }
  return !blocked;
}

export function resetPrimaryCheckout(clone: CleanupEndpoint, branch: LocalBranch, defaultBranch: string): boolean {
  const { path, pushUrl } = clone;
  const current = worktrees(path);
  const first = current[0];
  if (!first || realpathSync(first.path) !== path || first.branch !== branch.name || first.head !== branch.sha ||
      protectedBranch(branch.name, defaultBranch) || gitOperation(path)) return false;
  if (current.slice(1).some(worktree => worktree.branch === defaultBranch)) {
    throw new Error('The default branch is checked out in another worktree.');
  }

  const ref = `refs/heads/${defaultBranch}`;
  runGit(path, ['fetch', '--no-tags', '--', pushUrl, ref]);
  const localDefault = branches(path).find(candidate => candidate.name === defaultBranch);
  if (localDefault &&
      runGit(path, ['merge-base', '--is-ancestor', localDefault.sha, 'FETCH_HEAD'], 1) === undefined &&
      runGit(path, ['merge-base', '--is-ancestor', 'FETCH_HEAD', localDefault.sha], 1) === undefined) {
    throw new Error('The default branch cannot fast-forward.');
  }
  const active = worktrees(path)[0];
  if (active?.branch !== branch.name || active.head !== branch.sha || gitOperation(path)) return false;

  runGit(path, ['reset', '--hard', 'HEAD']);
  runGit(path, ['clean', '-fd']);
  if (localDefault) {
    runGit(path, ['switch', '--no-guess', '--no-overwrite-ignore', '--', defaultBranch]);
  } else {
    runGit(path, ['switch', '--no-guess', '--no-overwrite-ignore', '-c', defaultBranch, 'FETCH_HEAD']);
  }
  try {
    runGit(path, ['pull', '--ff-only', '--', pushUrl, ref]);
  } catch (error) {
    try {
      runGit(path, ['switch', '--no-guess', '--no-overwrite-ignore', '--', branch.name]);
    } catch (restore) {
      throw new Error(`${String(error)} Could not restore the primary checkout: ${String(restore)}`);
    }
    throw error;
  }
  return removeLocalBranch(path, branch);
}
