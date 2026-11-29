import { normalizeSavedItem, parseMutationJson } from '../save-item.ts';
import type { Input, Run } from '../../commands/save-item.ts';

export function saveItem(input: Input, run: Run) {
  let output: unknown;
  const fields = 'success issue { id identifier title url state { name } }';
  if (input.mode === 'create') {
    const destination = input.destination;
    if (!destination || typeof destination === 'string' || !destination.team?.trim()) {
      throw new Error('A Linear team destination is required.');
    }
    const variables = { payload: { teamId: destination.team,
      ...(destination.project ? { projectId: destination.project } : {}),
      ...(input.parent_item_id ? { parentId: input.parent_item_id } : {}),
      title: input.title, description: input.body, useDefaultTemplate: false } };
    output = parseMutationJson(run('linear', ['api', '--variables-json',
      JSON.stringify(variables), '--no-input'],
    `mutation CreateItem($payload: IssueCreateInput!) {
      issueCreate(input: $payload) { ${fields} }
    }`));
  } else {
    if (!input.item_id?.trim()) throw new Error('Existing item ID is required.');
    const variables = { id: input.item_id, payload: {
      title: input.title, description: input.body } };
    output = parseMutationJson(run('linear', ['api', '--variables-json',
      JSON.stringify(variables), '--no-input'],
    `mutation UpdateItem($id: String!, $payload: IssueUpdateInput!) {
      issueUpdate(id: $id, input: $payload) { ${fields} }
    }`));
  }
  const response = output as { data?: Record<string, { success?: boolean;
    issue?: Record<string, unknown> }>; errors?: unknown[] };
  const mutation = response.data?.[input.mode === 'create' ? 'issueCreate' : 'issueUpdate'];
  if (response.errors?.length || !mutation?.success || !mutation.issue) {
    throw new Error('Linear did not confirm the item mutation.');
  }
  return normalizeSavedItem(mutation.issue, input);
}
