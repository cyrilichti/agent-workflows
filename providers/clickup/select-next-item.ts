import { execFileSync } from 'node:child_process';

type Task = {
  name: string;
  id: string;
  url: string;
  list: { name: string } | null;
  status?: { status?: string };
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

export function scheduledCategory(name: string | undefined) {
  return categories[name?.trim().toLowerCase() ?? ''] ?? null;
}

export function fetchCandidates() {
  const output = execFileSync('clickup-cli', ['task', 'search', '--tag', 'agent-planned', '--subtasks', '--page', '0', '--output', 'json'], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const tasks = JSON.parse(output) as Task[];
  return tasks.map(task => {
    return {
      name: task.name,
      id: task.id,
      url: task.url,
      list: task.list?.name ?? null,
      category: scheduledCategory(task.status?.status),
      labels: task.tags.map(tag => tag.name),
      updatedAt: /^\d+$/.test(task.date_updated) ? Number(task.date_updated) : NaN,
    };
  });
}
