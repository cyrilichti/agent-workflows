import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export type Run = (program: string, args: string[], cwd?: string) => { stdout: string; stderr: string };
export function commandFailure(program: string, args: string[], status: number | null, error: Error | undefined, stderr: string): Error {
  const summary = `${program} ${args[0] ?? ''} failed (${error ? error.message : `exit ${status}`})`;
  // Docker Compose config can contain resolved credentials. Only include sbx diagnostics.
  const diagnostic = program === 'sbx' ? stderr.trim().slice(-4096) : '';
  return new Error(diagnostic ? `${summary}: ${diagnostic}` : `${summary}.`);
}
export const run: Run = (program, args, cwd) => {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8', timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw commandFailure(program, args, result.status, result.error, result.stderr);
  }
  return { stdout: result.stdout, stderr: result.stderr };
};

/** Serializable ownership record shared by preparation and teardown. */
export interface SandboxContext {
  version: 1;
  id: string;
  item_id: string;
  root: string;
  repositories: { source: string; worktree: string }[];
  docker: { name: string } | null;
  ports: { service: string; target: number; sandbox: number; host: number; protocol: string }[];
}

export type SandboxResult =
  | { status: 'prepared' | 'completed'; sandbox_context: SandboxContext }
  | { status: 'already_active'; sandbox_context?: never }
  | { status: 'failed'; stage: string; reason: string; sandbox_context?: SandboxContext };

export const ownerMarker = '.sandbox-owner.json';

export function recordOwnership(context: SandboxContext): void {
  const marker = join(context.root, ownerMarker);
  const temporary = `${marker}.${context.id}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(context), { mode: 0o600 });
    renameSync(temporary, marker);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

// The claim belongs to a single allocation and lives outside the reusable
// root, so it remains held through the last filesystem operation on that root.
export function claimSandbox(context: SandboxContext): () => void {
  const claim = join(dirname(context.root), `.${context.id}.sandbox-operation`);
  try {
    mkdirSync(claim, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Another sandbox operation is in progress.');
    throw error;
  }
  return () => rmdirSync(claim);
}

function hasReusableRoot(context: SandboxContext): boolean {
  return /^aw-sandbox-ticket-[a-f0-9]{64}$/.test(basename(context.root));
}

function makeRemovable(path: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  chmodSync(path, stat.mode | (stat.isDirectory() ? 0o700 : 0o600));
  if (stat.isDirectory()) for (const name of readdirSync(path)) makeRemovable(join(path, name));
}

export function validateContext(value: any): SandboxContext {
  if (!value || value.version !== 1 || typeof value.id !== 'string' || !/^aw-[0-9a-f-]{36}$/.test(value.id) ||
      typeof value.item_id !== 'string' || !value.item_id.trim() || typeof value.root !== 'string' || !isAbsolute(value.root) ||
      !basename(value.root).startsWith('aw-sandbox-') || !Array.isArray(value.repositories) || !Array.isArray(value.ports) ||
      !(value.docker === null || value.docker?.name === value.id)) throw new Error('Invalid sandbox context.');
  const paths = new Set<string>();
  for (const entry of value.repositories) {
    if (!entry || typeof entry.source !== 'string' || !isAbsolute(entry.source) || typeof entry.worktree !== 'string' ||
        !isAbsolute(entry.worktree) || dirname(entry.worktree) !== value.root || entry.source === entry.worktree || paths.has(entry.worktree)) {
      throw new Error('Invalid sandbox worktree identity.');
    }
    paths.add(entry.worktree);
  }
  verifyOwnership(value);
  return value;
}

function verifyOwnership(context: SandboxContext): boolean {
  const root = lstatSync(context.root, { throwIfNoEntry: false });
  if (!root) return false;
  const marker = join(context.root, ownerMarker);
  if (!root.isDirectory() || realpathSync(context.root) !== context.root ||
      !lstatSync(marker).isFile()) throw new Error('Invalid sandbox root.');
  const owner = JSON.parse(readFileSync(marker, 'utf8'));
  if (owner.id !== context.id || owner.root !== context.root || owner.item_id !== context.item_id ||
      JSON.stringify(owner.repositories) !== JSON.stringify(context.repositories) ||
      JSON.stringify(owner.docker) !== JSON.stringify(context.docker)) throw new Error('Sandbox ownership mismatch.');
  return true;
}

/** Shared by preparation rollback and explicit teardown. Keep identities on failure. */
export function removeResources(context: SandboxContext, execute: Run = run): void {
  validateContext(context);
  if (!hasReusableRoot(context)) {
    removeOwnedResources(context, execute);
    if (existsSync(context.root)) rmSync(context.root, { recursive: true });
    return;
  }
  if (!existsSync(context.root)) return;

  const release = claimSandbox(context);
  try {
    if (!verifyOwnership(context)) return;
    removeOwnedResources(context, execute);
    // Keep ownership readable if removing other files fails and cleanup is retried.
    for (const name of readdirSync(context.root)) {
      if (name !== ownerMarker) rmSync(join(context.root, name), { recursive: true });
    }
    rmSync(join(context.root, ownerMarker));
    try {
      rmdirSync(context.root);
    } catch (error) {
      recordOwnership(context);
      throw error;
    }
  } finally {
    release();
  }
}

function removeOwnedResources(context: SandboxContext, execute: Run): void {
  if (context.docker) {
    const sandboxes = JSON.parse(execute('sbx', ['ls', '--format', 'json', '--no-input']).stdout);
    if (!Array.isArray(sandboxes)) throw new Error('Invalid sbx inventory.');
    const sandbox = sandboxes.find(sandbox => sandbox.name === context.docker!.name);
    if (sandbox) {
      if (!Array.isArray(sandbox.workspaces) || !sandbox.workspaces.includes(context.root)) throw new Error('Docker sandbox workspace ownership mismatch.');
      execute('sbx', ['rm', '--force', '--no-input', context.docker.name]);
      const remaining = JSON.parse(execute('sbx', ['ls', '--format', 'json', '--no-input']).stdout);
      if (!Array.isArray(remaining) || remaining.some(sandbox => sandbox.name === context.docker!.name)) throw new Error('Docker sandbox removal incomplete.');
    }
  }
  for (const repository of [...context.repositories].reverse()) {
    const list = execFileSync('git', ['-C', repository.source, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' });
    if (list.split('\0').includes(`worktree ${repository.worktree}`)) {
      if (existsSync(repository.worktree)) makeRemovable(repository.worktree);
      execFileSync('git', ['-C', repository.source, 'worktree', 'remove', '--force', repository.worktree], { stdio: 'pipe' });
    } else if (existsSync(repository.worktree)) {
      // The root ownership record also covers a failed or interrupted Git add
      // that populated the recorded path without retaining its registration.
      makeRemovable(repository.worktree);
      rmSync(repository.worktree, { recursive: true });
    }
  }
}

export function teardown(value: any, execute: Run = run): SandboxResult {
  let stage = 'input';
  let context: SandboxContext | undefined;
  try {
    context = validateContext(value?.sandbox_context);
    stage = 'teardown';
    removeResources(context, execute);
    return { status: 'completed', sandbox_context: context };
  } catch (error) {
    return { status: 'failed', stage, reason: error instanceof Error ? error.message : String(error),
      ...(context ? { sandbox_context: context } : {}) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let result: SandboxResult;
  try { result = teardown(JSON.parse(readFileSync(0, 'utf8'))); }
  catch { result = { status: 'failed', stage: 'input', reason: 'Expected one JSON object on stdin.' }; }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.status === 'failed') process.exitCode = 1;
}
