import { postReview } from '../review-api.ts';
import type { Input, ReviewPost } from '../../commands/publish-inspection-review.ts';
import type { Finding } from '../../commands/reconcile-inspection-publication.ts';

type Destination = { host: string; path: string };

export function reviewDestination(parsed: URL, id: number): Destination | undefined {
  const marker = '/-/merge_requests/';
  const index = parsed.pathname.indexOf(marker);
  if (index > 0 && Number(parsed.pathname.slice(index + marker.length)) === id) {
    return { host: parsed.host, path: `projects/${encodeURIComponent(decodeURIComponent(parsed.pathname.slice(1, index)))}` +
        `/merge_requests/${id}/discussions` };
  }
  return undefined;
}

export function publishReview(destination: Destination, input: Input, unseen: Finding[],
  post: ReviewPost = (program, host, path, payload) => postReview(program, ['--header', 'Content-Type: application/json'], host, path, payload)
): string[] {
  const published: string[] = [];
  if (!input.comparison.start_sha) throw new Error('GitLab diff start SHA is required.');
  for (const finding of unseen) {
    const anchor = finding.anchor;
    const position = anchor ? {
      position_type: 'text', base_sha: input.comparison.base_sha,
      start_sha: input.comparison.start_sha, head_sha: input.head_sha,
      old_path: anchor.path, new_path: anchor.path,
      ...(anchor.side === 'LEFT' ? { old_line: anchor.line } : { new_line: anchor.line }),
    } : undefined;
    const response = post('glab', destination.host, destination.path,
      { body: finding.body, ...(position ? { position } : {}) });
    const notes = response.notes;
    if (typeof response.id !== 'string' || !Array.isArray(notes) ||
        !notes.some(note => typeof note === 'object' && note !== null &&
          (note as { body?: unknown }).body === finding.body)) {
      throw new Error('GitLab discussion publication was not observed.');
    }
    published.push(response.id);
  }
  return published;
}
