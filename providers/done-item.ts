import type { WorkItem } from '../commands/read-item.ts';

type NativeStatus = { id?: string; name?: string; status?: string };

function statusName(status: NativeStatus): string | undefined {
  return status.name ?? status.status;
}

export function describeWorkItemStatus(item: WorkItem): string {
  const status = item.status as NativeStatus | null;
  return status == null ? 'unavailable' : statusName(status) ?? 'unavailable';
}

export function observeWorkItemStatus(item: WorkItem): { id: string | undefined; name: string | undefined } {
  const status = item.status as NativeStatus;
  return { name: statusName(status), id: status.id };
}
