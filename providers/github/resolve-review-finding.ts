import { execFileSync } from 'node:child_process';
import type { CompletedFinding } from '../../commands/work-todo-plan.ts';
import { postReview } from '../review-api.ts';
import { findingStatus, onlyMatch } from '../review-resolution.ts';
import type { ReviewEntry } from '../review-resolution.ts';
import { repositoryFromRequest } from './update-request.ts';

type Comment = ReviewEntry & { node_id?: string; in_reply_to_id?: number };
type Activity = { comments: unknown[]; reviews: unknown[]; issue_comments: unknown[] };
type Thread = { id: string; isResolved: boolean; comments: { nodes: { id: string }[] } };

function reviewThreads(host: string, owner: string, repo: string, requestId: number): Thread[] {
  const query = `query($owner:String!, $repo:String!, $number:Int!, $endCursor:String) {
    repository(owner:$owner, name:$repo) { pullRequest(number:$number) {
      reviewThreads(first:100, after:$endCursor) {
        nodes { id isResolved comments(first:1) { nodes { id } } }
        pageInfo { hasNextPage endCursor }
      }
    } }
  }`;
  const output = execFileSync('gh', ['api', '--hostname', host, 'graphql', '--paginate', '--slurp',
    '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `repo=${repo}`,
    '-F', `number=${requestId}`], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  return (JSON.parse(output) as { data: { repository: { pullRequest: {
    reviewThreads: { nodes: Thread[] }
  } } } }[]).flatMap(page => page.data.repository.pullRequest.reviewThreads.nodes);
}

export function resolveReviewFinding(requestUrl: string, requestId: number, activity: Activity,
  finding: CompletedFinding, threads = reviewThreads, write = postReview): void {
  const { host, owner, repo } = repositoryFromRequest(requestUrl, requestId);
  const base = `repos/${owner}/${repo}`;
  const pull = `${base}/pulls/${requestId}`;
  const status = findingStatus(finding);
  const comments = activity.comments as Comment[];
  const reviews = activity.reviews as ReviewEntry[];
  const issues = activity.issue_comments as ReviewEntry[];
  const entries = [
    ...comments.map(entry => ({ entry, kind: 'inline' as const })),
    ...reviews.map(entry => ({ entry, kind: 'review' as const })),
    ...issues.map(entry => ({ entry, kind: 'issue' as const })),
  ];
  const { entry, kind } = onlyMatch(entries.filter(({ entry }) => status.matches(entry)),
    'Expected one original GitHub review entry.');
  if (kind === 'inline') {
    const comment = entry as Comment;
    const root = comment.in_reply_to_id === undefined ? comment :
      comments.find(candidate => candidate.id === comment.in_reply_to_id);
    if (!root?.node_id) throw new Error('GitHub root comment identity is unavailable.');
    const thread = onlyMatch(threads(host, owner, repo, requestId)
      .filter(candidate => candidate.comments.nodes[0]?.id === root.node_id),
      'Expected one GitHub review thread for the original comment.');
    if (thread.isResolved) return;
    const response = write('gh', [], host, 'graphql', {
      query: `mutation($thread:ID!) { resolveReviewThread(input:{threadId:$thread}) {
        thread { id isResolved }
      } }`,
      variables: { thread: thread.id },
    }) as { data?: { resolveReviewThread?: { thread?: Thread } } };
    const observed = response.data?.resolveReviewThread?.thread;
    if (observed?.id !== thread.id || observed.isResolved !== true) {
      throw new Error('GitHub did not confirm thread resolution.');
    }
    return;
  }
  if (finding.source_review === undefined) {
    const body = status.mark(entry.body);
    if (body === entry.body) return;
    const path = kind === 'review' ? `${pull}/reviews/${entry.id}`
      : `${base}/issues/comments/${entry.id}`;
    const result = write('gh', [], host, path, { body }, kind === 'review' ? 'PUT' : 'PATCH');
    if (result.id !== entry.id || result.body !== body) {
      throw new Error('GitHub did not confirm the finding status.');
    }
    return;
  }
  if (status.hasReply(issues)) return;
  const anchor = kind === 'review' ? 'pullrequestreview' : 'issuecomment';
  const body = status.reply(`${requestUrl}#${anchor}-${entry.id}`);
  const result = write('gh', [], host, `${base}/issues/${requestId}/comments`, { body });
  if (result.body !== body) throw new Error('GitHub did not confirm the linked finding status.');
}
