import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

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
