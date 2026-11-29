import { postReview } from '../review-api.ts';
import type { Input, ReviewPost } from '../../commands/publish-inspection-review.ts';
import type { Finding } from '../../commands/reconcile-inspection-publication.ts';

type Destination = { host: string; path: string };

export function reviewDestination(parsed: URL, id: number): Destination | undefined {
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 4 && segments[2] === 'pull' && Number(segments[3]) === id) {
    return { host: parsed.host, path: `repos/${segments[0]}/${segments[1]}/pulls/${id}/reviews` };
  }
  return undefined;
}

export function publishReview(destination: Destination, input: Input, unseen: Finding[],
  post: ReviewPost = (program, host, path, payload) => postReview(program, [], host, path, payload)
): string[] {
  const comments = unseen.filter(finding => finding.anchor).map(finding => ({
    body: finding.body, path: finding.anchor!.path,
    line: finding.anchor!.line, side: finding.anchor!.side,
  }));
  const body = unseen.filter(finding => !finding.anchor).map(finding => finding.body)
    .join('\n\n');
  const response = post('gh', destination.host, destination.path,
    { commit_id: input.head_sha, event: 'COMMENT', body, comments });
  if (typeof response.id !== 'number' || response.state !== 'COMMENTED') {
    throw new Error('GitHub review publication was not observed.');
  }
  return [String(response.id)];
}
