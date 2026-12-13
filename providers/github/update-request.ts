import { execFileSync } from 'node:child_process';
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

export function repositoryFromRequest(requestUrl: string, requestId: number): GitHubRepository {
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
