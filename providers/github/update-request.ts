import { execFileSync } from 'node:child_process';
import type { FindingSelector } from '../../commands/update-request.ts';
import type { GitHubRepository } from '../../commands/resolve-version-repository.ts';

export function replaceDescription(repository: GitHubRepository, requestId: number, body: string): void {
  execFileSync('gh', [
    'api', '--hostname', repository.host, '--method', 'PATCH', '--input', '-',
    `repos/${repository.owner}/${repository.repo}/pulls/${requestId}`,
  ], { encoding: 'utf8', input: JSON.stringify({ body }) });
}

export function markReady(repository: GitHubRepository, requestId: number,
  title: string | undefined, draft: boolean): void {
  if (title !== undefined) {
    execFileSync('gh', [
      'api', '--hostname', repository.host, '--method', 'PATCH', '--input', '-',
      `repos/${repository.owner}/${repository.repo}/pulls/${requestId}`,
    ], { encoding: 'utf8', input: JSON.stringify({ title }) });
  }
  if (draft) {
    execFileSync('gh', ['pr', 'ready', String(requestId), '--repo',
      `${repository.host}/${repository.owner}/${repository.repo}`], { encoding: 'utf8' });
  }
}

function repositoryFromRequest(requestUrl: string, requestId: number): GitHubRepository {
  const url = new URL(requestUrl);
  const path = url.pathname.split('/').filter(Boolean);
  if (path.length !== 4 || path[2] !== 'pull' || Number(path[3]) !== requestId) {
    throw new Error('Invalid pull request identity.');
  }
  return { host: url.host, owner: path[0]!, repo: path[1]! };
}

export function bindRequest(requestUrl: string, requestId: number) {
  const repository = repositoryFromRequest(requestUrl, requestId);
  return {
    replaceDescription: (body: string) => replaceDescription(repository, requestId, body),
    markReady: (title: string | undefined, draft: boolean) => markReady(repository, requestId, title, draft),
  };
}

type InlineComment = { id: number; body: string; node_id: string; in_reply_to_id?: number };
type ReviewThread = { id: string; isResolved: boolean; comments: { nodes: { id: string }[] } };

export function resolveFindingThreads(requestUrl: string, requestId: number, comments: unknown[],
  findings: FindingSelector[]): void {
  const { host, owner, repo } = repositoryFromRequest(requestUrl, requestId);
  const inline = comments as InlineComment[];
  const roots = new Set<string>();
  for (const comment of inline) {
    if (!findings.some(finding => finding.sourceReview === undefined
      ? comment.body?.includes(finding.marker) : String(comment.id) === finding.sourceReview)) continue;
    const root = comment.in_reply_to_id === undefined ? comment :
      inline.find(candidate => candidate.id === comment.in_reply_to_id);
    if (!root?.node_id) throw new Error(`Missing root for GitHub comment ${comment.id}.`);
    roots.add(root.node_id);
  }
  if (!roots.size) return;

  const query = `query($owner:String!, $repo:String!, $number:Int!, $endCursor:String) {
    repository(owner:$owner, name:$repo) { pullRequest(number:$number) {
      reviewThreads(first:100, after:$endCursor) {
        nodes { id isResolved comments(first:1) { nodes { id } } }
        pageInfo { hasNextPage endCursor }
      }
    } }
  }`;
  const api = ['api', '--hostname', host, 'graphql'];
  const output = execFileSync('gh', [...api, '--paginate', '--slurp', '-f', `query=${query}`,
    '-f', `owner=${owner}`, '-f', `repo=${repo}`, '-F', `number=${requestId}`],
  { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  const pages = JSON.parse(output) as { data: { repository: { pullRequest: {
    reviewThreads: { nodes: ReviewThread[] }
  } } } }[];
  const threads = pages.flatMap(page => page.data.repository.pullRequest.reviewThreads.nodes);
  for (const root of roots) {
    const thread = threads.find(candidate => candidate.comments.nodes[0]?.id === root);
    if (!thread) throw new Error(`Missing GitHub thread for comment ${root}.`);
    if (thread.isResolved) continue;
    const resolved = execFileSync('gh', [...api, '-f',
      'query=mutation($id:ID!) { resolveReviewThread(input:{threadId:$id}) { thread { isResolved } } }',
      '-f', `id=${thread.id}`, '--jq', '.data.resolveReviewThread.thread.isResolved'],
    { encoding: 'utf8' }).trim();
    if (resolved !== 'true') throw new Error(`GitHub did not resolve thread ${thread.id}.`);
  }
}
