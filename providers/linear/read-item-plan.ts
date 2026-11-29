import type { ItemComment } from '../../commands/read-item.ts';

export function extractPlanComment(comments: ItemComment[], marker: string): string {
  const comment = comments.find(candidate => candidate.body.startsWith(marker));
  if (!comment) {
    throw new Error('No approved plan comment is available.');
  }
  return comment.body.slice(marker.length);
}
