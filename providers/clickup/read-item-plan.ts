import type { ItemComment } from '../../commands/read-item.ts';

export function extractPlanComment(comments: ItemComment[], marker: string): string {
  const renderedMarker = marker.slice(0, -1);
  const comment = comments.find((candidate) => {
    return candidate.body.startsWith(marker)
      || candidate.body.startsWith(renderedMarker);
  });
  if (!comment) {
    throw new Error('No approved plan comment is available.');
  }
  if (!comment.body.startsWith(marker)) {
    const content = comment.body.slice(renderedMarker.length);
    if (!content.startsWith('# ') || !content.endsWith('\n')) {
      throw new Error('Invalid ClickUp approved plan content.');
    }
    return content.slice(0, -1);
  }
  const content = comment.body.slice(marker.length);
  const fence = /^(`{3,})markdown\n/.exec(content);
  if (!fence || !content.endsWith(`\n${fence[1]}`)) {
    throw new Error('Invalid ClickUp approved plan fence.');
  }
  return content.slice(fence[0].length, -`\n${fence[1]}`.length);
}
