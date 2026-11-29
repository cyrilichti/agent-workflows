import type { Run } from '../../commands/publish-item-comment.ts';

export function publishItemComment(itemId: string, comment: string, run: Run,
  parseJson: (output: string) => unknown) {
  const response = parseJson(run('clickup-cli', ['comment', 'create', '--task',
    itemId, '--text', comment, '--markdown', '--output', 'json'])) as
    { id?: string; success?: boolean } | Array<{ id?: string; success?: boolean }>;
  const record = Array.isArray(response) ? response.length === 1 ? response[0] : null : response;
  if (!record?.id || record.success === false) {
    throw new Error('ClickUp did not identify the created comment.');
  }
  return { status: 'published' as const, published: true, comment_id: record.id };
}
