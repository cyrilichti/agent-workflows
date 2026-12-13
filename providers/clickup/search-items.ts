import type { ItemMatch, ItemTitle } from '../../commands/search-items.ts';
import { readJson } from './read-item.ts';

export function listItemTitles(list: string, label?: string): ItemTitle[] {
  const tasks = readJson(['task', 'list', '--list', list, '--all', '--include-closed',
    '--subtasks', '--output', 'json']) as Array<{
      id: string; name: string; url: string; status: { type: string }; date_closed?: string | null;
      tags?: Array<{ name: string }>;
    }>;
  return tasks.filter(task => !label || task.tags?.some(tag => tag.name === label))
    .map(task => ({ item_id: task.id, title: task.name, url: task.url,
      closed: task.status.type === 'closed' || Boolean(task.date_closed) }));
}

function normalizeTitle(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function searchItems(query: string): ItemMatch[] {
  const tasks = readJson([
    'task',
    'search',
    '--page',
    '0',
    '--include-closed',
    '--subtasks',
    '--output',
    'json',
  ]) as Array<{
    id: string;
    name: string;
    status?: { status: string };
    list?: { name: string };
  }>;
  const phrase = normalizeTitle(query);
  return tasks
    .filter((task) => {
      return normalizeTitle(task.name).includes(phrase);
    })
    .sort((a, b) => {
      return Number(normalizeTitle(b.name) === phrase) - Number(normalizeTitle(a.name) === phrase);
    })
    .slice(0, 5)
    .map((task) => {
      return {
        provider_id: task.id,
        title: task.name,
        status: task.status?.status ?? null,
        destination: task.list?.name ?? null,
      };
    });
}

export const noMatchesMessage = 'No item matches on the first page of ClickUp search.';

export { searchItems as findMatches };
