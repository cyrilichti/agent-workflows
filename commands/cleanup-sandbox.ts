import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { commandFailure, ownerMarker, teardown, validateContext, type Run } from './sandbox-teardown.ts';
import { cleanupExpired, cleanupTimeout } from './cleanup-budget.ts';

export const sandboxDirectory = join(homedir(), 'sandboxes');

const runTeardownCommand: Run = (program, args, cwd) => {
  const result = spawnSync(program, args, {
    cwd, encoding: 'utf8', timeout: cleanupTimeout(20_000), killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw commandFailure(program, args, result.status, result.error, result.stderr);
  }
  return { stdout: result.stdout, stderr: result.stderr };
};

export function isSandboxWorktree(path: string, directory = sandboxDirectory): boolean {
  const parent = existsSync(directory) ? realpathSync(directory) : directory;
  const candidate = existsSync(path) ? realpathSync(path) : path;
  return [relative(parent, candidate), relative(directory, path)].some(part =>
    !isAbsolute(part) && part.split(sep)[0]?.startsWith('aw-sandbox-'));
}

export function cleanSandboxes(
  completion: (itemId: string) => boolean | undefined,
  directory = sandboxDirectory,
): { resource: string; outcome?: string; reason?: string }[] {
  if (!existsSync(directory)) return [];
  const parent = realpathSync(directory);
  const results: { resource: string; outcome?: string; reason?: string }[] = [];
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.name.startsWith('aw-sandbox-')) continue;
    if (cleanupExpired()) {
      results.push({ resource: parent, reason: 'Sandbox cleanup time budget exhausted.' });
      break;
    }
    const root = join(parent, entry.name);
    try {
      if (!entry.isDirectory()) throw new Error('Invalid sandbox directory.');
      const marker = join(root, ownerMarker);
      if (!existsSync(marker) || !lstatSync(marker).isFile()) {
        results.push({ resource: root, outcome: 'sandbox ownership unavailable' });
        continue;
      }
      const value = JSON.parse(readFileSync(marker, 'utf8'));
      if (value?.root !== root) throw new Error('Sandbox ownership does not match the discovered directory.');
      const context = validateContext(value);
      if (completion(context.item_id) !== true) {
        results.push({ resource: root, outcome: 'sandbox retained' });
        continue;
      }
      const result = teardown({ sandbox_context: context }, runTeardownCommand);
      if (result.status === 'failed') throw new Error(result.reason);
      results.push({ resource: root, outcome: 'sandbox removed' });
    } catch (error) {
      results.push({ resource: root, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
