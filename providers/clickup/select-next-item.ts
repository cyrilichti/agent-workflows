import { execFileSync } from 'node:child_process';

type TaskStatus = { status?: string; type?: string };

type Task = {
  name: string;
  id: string;
  url: string;
  list: { name: string } | null;
  status?: TaskStatus;
  dependencies: Array<{ task_id: string; depends_on: string }>;
  tags: Array<{ name: string }>;
  date_updated: string;
};

const categories: Record<string, 'waiting' | 'review'> = {
  open: 'waiting',
  backlog: 'waiting',
  todo: 'waiting',
  'to do': 'waiting',
  review: 'review',
  'in review': 'review',
};

function queryClickUp<T>(args: string[]): T {
  const output = execFileSync('clickup-cli', args, {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(output) as T;
}

function readBlockerCompletion(id: string): boolean {
  const tasks = queryClickUp<Array<Pick<Task, 'id' | 'status'>>>(['task', 'get', id, '--output', 'json']);
  if (tasks.length !== 1 || tasks[0]?.id !== id) {
    throw new Error('Expected one ClickUp blocking task.');
  }
  const status = tasks[0].status;
  const name = status?.status?.trim().toLowerCase() ?? '';
  if (['canceled', 'cancelled', 'annulé', 'annulée'].includes(name)) return false;
  return status?.type === 'done' || status?.type === 'closed';
}

export function fetchCandidates() {
  const tasks = queryClickUp<Task[]>(['task', 'search', '--tag', 'agent-planned', '--subtasks', '--page', '0', '--output', 'json']);
  const blockerCompletion = new Map<string, boolean>();

  return tasks.map(task => {
    const blocked = task.dependencies.some(({ task_id, depends_on }) => {
      if (task_id !== task.id) return false;
      if (!blockerCompletion.has(depends_on)) {
        blockerCompletion.set(depends_on, readBlockerCompletion(depends_on));
      }
      return blockerCompletion.get(depends_on) === false;
    });
    const status = task.status?.status?.trim().toLowerCase();
    return {
      name: task.name,
      id: task.id,
      url: task.url,
      list: task.list?.name ?? null,
      category: status ? categories[status] ?? null : null,
      blocked,
      labels: task.tags.map(tag => tag.name),
      updatedAt: /^\d+$/.test(task.date_updated) ? Number(task.date_updated) : NaN,
    };
  });
}
