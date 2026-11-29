import { normalizeSavedItem, parseMutationJson } from '../save-item.ts';
import type { Input, Run } from '../../commands/save-item.ts';

export function saveItem(input: Input, run: Run) {
  let output: unknown;
  const body = input.body.startsWith('@') ? `@${input.body}` : input.body;
  const title = input.title.startsWith('@') ? `@${input.title}` : input.title;
  if (input.mode === 'create') {
    const list = input.destination;
    if (typeof list !== 'string' || !list.trim()) {
      throw new Error('A ClickUp List destination is required.');
    }
    output = parseMutationJson(run('clickup-cli', ['task', 'create', '--list', list,
      ...(input.parent_item_id ? ['--parent', input.parent_item_id] : []),
      '--name', title, '--description', body, '--output', 'json']));
  } else {
    if (!input.item_id?.trim()) throw new Error('Existing item ID is required.');
    output = parseMutationJson(run('clickup-cli', ['task', 'update', input.item_id, '--name',
      title, '--description', body, '--output', 'json']));
  }
  return normalizeSavedItem(output, input);
}
