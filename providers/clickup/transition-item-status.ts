import type { WorkItem } from '../../commands/read-item.ts';
import { readJson } from './read-item.ts';

type NativeStatus = { id?: string; status?: string; name?: string; type?: string };
export type ItemStatus = { id: string; name: string; category: 'active' | 'review' | 'completed' | 'closed' | 'other' };

function readSingle<T>(args: string[], kind: string): T {
  const result = readJson(args);
  const record = Array.isArray(result) ? result.length === 1 ? result[0] : null : result;
  if (!record || typeof record !== 'object') {
    throw new Error(`Expected one ClickUp ${kind}.`);
  }
  return record as T;
}

function normalize(status: NativeStatus): ItemStatus {
  const name = status.status ?? status.name ?? '';
  const type = status.type?.toLowerCase();
  let category: ItemStatus['category'] = 'other';
  if (type === 'done') {
    category = 'completed';
  } else if (type === 'closed') {
    category = 'closed';
  } else if (type === 'custom') {
    category = 'active';
  }
  return { id: String(status.id ?? name), name, category };
}

export function readStatuses(itemId: string, officialItem?: Record<string, unknown>): {
  current_status: ItemStatus; available_statuses: ItemStatus[]; item_reference: string;
} {
  let task: Record<string, unknown>;
  if (officialItem?.status && officialItem?.list) {
    task = officialItem;
  } else {
    task = readSingle<Record<string, unknown>>(['task', 'get', itemId, '--output', 'json'], 'task');
  }
  const listId = (task.list as { id: string }).id;
  const list = readSingle<{ statuses: NativeStatus[] }>(
    ['list', 'get', listId, '--output', 'json'], 'list');
  return {
    current_status: normalize(task.status as NativeStatus),
    available_statuses: list.statuses.map(normalize),
    item_reference: itemId,
  };
}

export function applyStatus(itemId: string, target: ItemStatus): ItemStatus {
  const result = readSingle<{ status: NativeStatus }>([
    'task', 'update', itemId, '--status', target.name, '--output', 'json',
  ], 'updated task');
  if (!result.status) {
    throw new Error('ClickUp did not return the resulting status.');
  }
  return normalize(result.status);
}

export function readStatusesForWorkItem(item: WorkItem) {
  return readStatuses(item.id, { status: item.status,
    list: (item.destination as { list: unknown }).list });
}
