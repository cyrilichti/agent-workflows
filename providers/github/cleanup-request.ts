import { api } from '../cleanup-request.ts';
import type { CleanupDelivery } from '../../commands/cleanup-remote.ts';

export const provider = 'github' as const;

export function matchDelivery(pathname: string): RegExpExecArray | null {
  return /^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/.exec(pathname);
}

export function readDelivery(url: URL, repository: string, number: string): CleanupDelivery {
  const pull = api<{
    number: number; merged: boolean;
    head: { sha: string; ref: string; repo?: { id: number; full_name: string } };
    base: { ref: string; repo: { id: number; full_name: string; default_branch: string } };
  }>('gh', url.host, `repos/${repository}/pulls/${number}`);
  if (pull.number !== Number(number) || !pull.merged || !pull.head.repo ||
      pull.head.repo.id !== pull.base.repo.id ||
      pull.head.repo.full_name.toLowerCase() !== repository.toLowerCase()) {
    throw new Error('Expected a merged pull request from the same repository.');
  }
  return { provider: 'github', host: url.host, repository: pull.head.repo.full_name,
    request: url.href, branch: pull.head.ref, target: pull.base.ref,
    defaultBranch: pull.base.repo.default_branch, sha: pull.head.sha };
}
