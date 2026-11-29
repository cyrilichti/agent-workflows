import type { Run } from '../../commands/create-blocking-relations.ts';

export function createBlockingRelation(blockedItem: string, blocker: string, run: Run): void {
  run('clickup-cli', ['task', 'add-dep', blockedItem,
    '--depends-on', blocker, '--output', 'json']);
}
