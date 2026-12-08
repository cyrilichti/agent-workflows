import { cleanupTimeout } from '../../commands/cleanup-budget.ts';
import { readJson } from './read-item.ts';
import type { CleanupWindow } from '../../commands/cleanup-remote.ts';

type ClickUpTask = { id: string; date_done?: string | null; status?: { type?: string } };

export function itemCompletion(id: string): boolean | undefined {
  const tasks = readJson(['task', 'get', id, '--output', 'json'], cleanupTimeout) as ClickUpTask[];
  if (!Array.isArray(tasks) || tasks.length > 1) throw new Error('Cannot verify current ClickUp task status.');
  const type = tasks[0]?.status?.type;
  return type ? type === 'done' : undefined;
}

export function completedItems(_window: CleanupWindow, within: (time: number) => boolean): string[] {
  const matches = new Set<string>();
  const pages = new Set<string>();
  for (let page = 0; ; page++) {
    const tasks = readJson(['task', 'search', '--tag', 'agent-inspected', '--subtasks',
      '--include-closed', '--page', String(page), '--output', 'json'], cleanupTimeout) as
      ClickUpTask[];
    if (!Array.isArray(tasks)) throw new Error('Cannot list completed ClickUp tasks.');
    for (const item of tasks) {
      const time = Number(item.date_done ?? NaN);
      if (item.status?.type === 'done' && within(time)) matches.add(item.id);
    }
    if (tasks.length < 100) return [...matches];
    const key = tasks.map(task => task.id).join(',');
    if (pages.has(key)) throw new Error('ClickUp pagination did not advance.');
    pages.add(key);
  }
}
