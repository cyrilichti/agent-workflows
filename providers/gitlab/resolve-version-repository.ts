import type { GitLabRepository } from '../../commands/resolve-version-repository.ts';

export function buildRepository(host: string, parts: string[]): GitLabRepository {
  const path = parts.join('/');
  return { host, path, url: `https://${host}/${parts.map(encodeURIComponent).join('/')}` };
}

export function repositoryName(repository: GitLabRepository): string {
  return `${repository.host}/${repository.path}`;
}

export function sameRepository(left: string, right: string): boolean {
  return left === right;
}
