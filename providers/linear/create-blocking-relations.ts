import type { Run } from '../../commands/create-blocking-relations.ts';

export function createBlockingRelation(blockedItem: string, blocker: string, run: Run): void {
  run('linear', ['issue', 'relation', 'add', blockedItem,
    'blocked-by', blocker, '--no-input']);
}
