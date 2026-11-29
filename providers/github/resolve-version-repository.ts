import type { GitHubRepository } from '../../commands/resolve-version-repository.ts';

export function buildRepository(host: string, parts: string[]): GitHubRepository {
  return { host, owner: parts[0]!, repo: parts[1]! };
}

export function repositoryName(repository: GitHubRepository): string {
  return `${repository.host}/${repository.owner}/${repository.repo}`;
}

export function sameRepository(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}
