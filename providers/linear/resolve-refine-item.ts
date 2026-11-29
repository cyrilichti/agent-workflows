import type { execFileSync } from 'node:child_process';
import type { WorkItem } from '../../commands/read-item.ts';

export function readRefineRelations(item: WorkItem, run: typeof execFileSync): string {
  return run('linear', ['issue', 'relation', 'list', item.identifier!, '--no-input'],
    { encoding: 'utf8' }).toString();
}
