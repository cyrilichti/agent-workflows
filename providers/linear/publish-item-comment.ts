import type { Run } from '../../commands/publish-item-comment.ts';

export function publishItemComment(itemId: string, comment: string, run: Run,
  parseJson: (output: string) => unknown) {
  const response = parseJson(run('linear', ['--no-input', 'api', '--variables-json',
    JSON.stringify({ itemId: itemId })],
  'query PlanItemReference($itemId: String!) { issue(id: $itemId) { identifier } }')) as
    { data?: { issue?: { identifier?: string } | null }; errors?: unknown[] };
  const identifier = response.data?.issue?.identifier;
  if (response.errors?.length || !identifier?.trim()) {
    throw new Error('Linear item identifier is unavailable.');
  }
  const output = run('linear', ['issue', 'comment', 'add', identifier,
    '--body-file', '-', '--yes', '--no-input'], comment);
  const url = output.match(/https:\/\/\S+#comment-[\w-]+/)?.[0];
  if (!url || !/Added comment to issue/.test(output)) {
    throw new Error('Linear did not identify the created comment.');
  }
  return { status: 'published' as const, published: true, comment_url: url };
}
