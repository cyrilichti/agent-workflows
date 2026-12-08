import { execFileSync } from 'node:child_process';
import { cleanupTimeout } from '../../commands/cleanup-budget.ts';
import { json } from '../item-destination.ts';
import type { CleanupWindow } from '../../commands/cleanup-remote.ts';

type ClickUpTask = { id: string; date_done?: string | null; status?: { type?: string } };

function readCleanupTasks(args: string[]): ClickUpTask[] {
  const result = json((program, cliArgs) => execFileSync(program, cliArgs, {
    encoding: 'utf8', timeout: cleanupTimeout(20_000), killSignal: 'SIGKILL',
    maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  }), 'clickup-cli', args);
  if (!Array.isArray(result)) throw new Error('Cannot read ClickUp cleanup tasks.');
  return result;
}

export function itemCompletion(id: string): boolean | undefined {
  const tasks = readCleanupTasks(['task', 'get', id, '--output', 'json']);
  if (tasks.length > 1) throw new Error('Cannot verify current ClickUp task status.');
  const type = tasks[0]?.status?.type;
  return type ? type === 'done' : undefined;
}

export function completedItems(_window: CleanupWindow, within: (time: number) => boolean): string[] {
  const matches = new Set<string>();
  const pages = new Set<string>();
  for (let page = 0; ; page++) {
    const tasks = readCleanupTasks(['task', 'search', '--tag', 'agent-inspected', '--subtasks',
      '--include-closed', '--page', String(page), '--output', 'json']);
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
