import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ownerMarker, teardown, validateContext } from './sandbox-teardown.ts';

export const sandboxDirectory = join(homedir(), 'sandboxes');

export function isSandboxWorktree(path: string, directory = sandboxDirectory): boolean {
  const parent = existsSync(directory) ? realpathSync(directory) : directory;
  const candidate = existsSync(path) ? realpathSync(path) : path;
  return [relative(parent, candidate), relative(directory, path)].some(part =>
    !isAbsolute(part) && part.split(sep)[0]?.startsWith('aw-sandbox-'));
}

export function cleanSandboxes(
  completion: (itemId: string) => boolean | undefined,
  directory = sandboxDirectory,
  remove = teardown,
): { resource: string; outcome?: string; reason?: string }[] {
  if (!existsSync(directory)) return [];
  const parent = realpathSync(directory);
  return readdirSync(parent, { withFileTypes: true })
    .filter(entry => entry.name.startsWith('aw-sandbox-'))
    .map(entry => {
      const root = join(parent, entry.name);
      try {
        if (!entry.isDirectory()) throw new Error('Invalid sandbox directory.');
        const marker = join(root, ownerMarker);
        if (!existsSync(marker) || !lstatSync(marker).isFile()) {
          return { resource: root, outcome: 'sandbox ownership unavailable' };
        }
        const value = JSON.parse(readFileSync(marker, 'utf8'));
        if (value?.root !== root) throw new Error('Sandbox ownership does not match the discovered directory.');
        const context = validateContext(value);
        if (completion(context.item_id) !== true) return { resource: root, outcome: 'sandbox retained' };
        const result = remove({ sandbox_context: context });
        if (result.status === 'failed') throw new Error(result.reason);
        return { resource: root, outcome: 'sandbox removed' };
      } catch (error) {
        return { resource: root, reason: error instanceof Error ? error.message : String(error) };
      }
    });
}
