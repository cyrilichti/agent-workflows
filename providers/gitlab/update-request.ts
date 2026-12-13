import { execFileSync } from 'node:child_process';
import type { FindingSelector } from '../../commands/update-request.ts';
import type { GitLabRepository } from '../../commands/resolve-version-repository.ts';

export function replaceDescription(repository: GitLabRepository, requestId: number, body: string): void {
  execFileSync('glab', [
    'mr', 'update', String(requestId), '--repo', repository.url,
    '--description', body,
  ], { encoding: 'utf8' });
}

export function markReady(repository: GitLabRepository, requestId: number,
  title: string | undefined): void {
  const args = ['mr', 'update', String(requestId), '--repo', repository.url, '--ready'];
  if (title !== undefined) args.push('--title', title);
  execFileSync('glab', args, { encoding: 'utf8' });
}

function repositoryFromRequest(requestUrl: string, requestId: number): GitLabRepository {
  const url = new URL(requestUrl);
  const marker = '/-/merge_requests/';
  const index = url.pathname.indexOf(marker);
  if (index < 0 || Number(url.pathname.slice(index + marker.length)) !== requestId) {
    throw new Error('Invalid merge request identity.');
  }
  return { host: url.host, path: decodeURIComponent(url.pathname.slice(1, index)),
    url: requestUrl.slice(0, requestUrl.indexOf(marker)) };
}

export function bindRequest(requestUrl: string, requestId: number) {
  const repository = repositoryFromRequest(requestUrl, requestId);
  return {
    replaceDescription: (body: string) => replaceDescription(repository, requestId, body),
    markReady: (title: string | undefined) => markReady(repository, requestId, title),
  };
}

type Note = { id: number; body: string; resolvable?: boolean; resolved?: boolean };
type Discussion = { id: string; notes: Note[] };

export function resolveFindingThreads(requestUrl: string, requestId: number, activity: unknown[],
  findings: FindingSelector[]): void {
  const repo = repositoryFromRequest(requestUrl, requestId);
  for (const discussion of activity as Discussion[]) {
    const open = discussion.notes.filter(note => note.resolvable && !note.resolved);
    if (!open.length || !discussion.notes.some(note => findings.some(finding =>
      finding.sourceReview === undefined ? note.body?.includes(finding.marker) :
        String(note.id) === finding.sourceReview))) continue;
    const path = `projects/${encodeURIComponent(repo.path)}/merge_requests/${requestId}/discussions/${encodeURIComponent(discussion.id)}`;
    const output = execFileSync('glab', ['api', '--hostname', repo.host, '--method', 'PUT',
      '--header', 'Content-Type: application/json', '--input', '-', path],
    { input: JSON.stringify({ resolved: true }), encoding: 'utf8' });
    const updated = JSON.parse(output) as Discussion;
    if (updated.id !== discussion.id || !open.every(note =>
      updated.notes?.some(current => current.id === note.id && current.resolved))) {
      throw new Error(`GitLab did not resolve discussion ${discussion.id}.`);
    }
  }
}
