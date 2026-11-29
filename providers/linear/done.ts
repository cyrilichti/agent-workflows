import type { WorkItem } from '../../commands/read-item.ts';
import { readStatuses } from './transition-item-status.ts';

export { applyStatus } from './transition-item-status.ts';
export { describeWorkItemStatus, observeWorkItemStatus } from '../done-item.ts';

export function readStatusesForWorkItem(item: WorkItem) {
  return readStatuses(item.id, { state: item.status,
    team: (item.destination as { team: unknown }).team, identifier: item.identifier });
}
