import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

export function sandboxItem(root: string): string | undefined {
  const marker = join(dirname(root), '.sandbox-owner.json');
  if (!existsSync(marker)) return undefined;
  const context = JSON.parse(readFileSync(marker, 'utf8'));
  if (context.root === dirname(root) && typeof context.item_id === 'string' &&
    context.repositories?.some((entry: { worktree: string }) => entry.worktree === root)) {
    return context.item_id;
  }
  return undefined;
}

export function ticketSuffix(itemId: string): string {
  return createHash('sha256').update(itemId).digest('hex').slice(0, 20);
}

export function sandboxBranch(root: string, branch: string): string | undefined {
  const item = sandboxItem(root);
  return item ? `sandbox-delivery/${ticketSuffix(item)}/${branch}` : undefined;
}

export function matchesDeliveryBranch(root: string, actual: string, expected: string): boolean {
  return actual === expected || actual === sandboxBranch(root, expected);
}

function savedPlan(root: string, reference: string): string | undefined {
  const item = sandboxItem(root);
  if (!item) return;
  const common = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' }).trim();
  const key = createHash('sha256').update(item).update('\0').update(relative(root, join(root, reference))).digest('hex');
  return join(common, 'agent-workflows', 'plans', key);
}

export function saveSandboxPlan(root: string, reference: string, content: string): void {
  const saved = savedPlan(root, reference);
  if (!saved) return;
  mkdirSync(dirname(saved), { recursive: true, mode: 0o700 });
  const temp = `${saved}.${randomUUID()}`;
  writeFileSync(temp, content, { mode: 0o600 });
  renameSync(temp, saved);
}

export function restoreSandboxPlan(root: string, reference: string): void {
  const saved = savedPlan(root, reference);
  if (!saved || !existsSync(saved)) return;
  const file = join(root, reference);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, readFileSync(saved));
}
