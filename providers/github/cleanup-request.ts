import { api } from '../cleanup-request.ts';
import type { CleanupDelivery, CleanupRepository, RequestState } from '../../commands/cleanup-remote.ts';

export const provider = 'github' as const;

type Repository = { id: number; full_name: string; default_branch: string };
type Pull = {
  number: number; state: string; merged?: boolean; merged_at?: string | null;
  head: { sha: string; ref: string; repo?: Repository | null };
  base: { ref: string; repo: Repository };
};

export function matchDelivery(pathname: string): RegExpExecArray | null {
  return /^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/.exec(pathname);
}

function pullState(pull: Pull): RequestState {
  if (pull.merged || pull.merged_at) return 'merged';
  if (pull.state === 'closed' || pull.state === 'open') return pull.state;
  throw new Error('Cannot verify pull request state.');
}

export function readDelivery(url: URL, repository: string, number: string): CleanupDelivery {
  const pull = api<Pull>('gh', url.host, `repos/${repository}/pulls/${number}`);
  const source = pull.head.repo;
  if (pull.number !== Number(number) || pull.base.repo.full_name.toLowerCase() !== repository.toLowerCase() ||
      !source?.id || !source.full_name || !source.default_branch) {
    throw new Error('Cannot verify the pull request source repository.');
  }
  return { provider, host: url.host, repository: source.full_name, repositoryId: source.id,
    request: url.href, state: pullState(pull), branch: pull.head.ref, target: pull.base.ref,
    defaultBranch: source.default_branch, sha: pull.head.sha };
}

export function requestsForBranch(source: CleanupRepository, branch: string, target = source.repository): RequestState[] {
  const [owner] = source.repository.split('/');
  const head = encodeURIComponent(`${owner}:${branch}`);
  const states: RequestState[] = [];
  for (let page = 1; ; page++) {
    const pulls = api<Pull[]>('gh', source.host, `repos/${target}/pulls?state=all&head=${head}&per_page=100&page=${page}`);
    if (!Array.isArray(pulls)) throw new Error('Cannot verify pull requests for the source branch.');
    for (const pull of pulls) {
      const repository = pull.head.repo;
      if (pull.head.ref === branch && repository?.full_name.toLowerCase() === source.repository.toLowerCase() &&
          (source.repositoryId === undefined || source.repositoryId === repository.id)) states.push(pullState(pull));
    }
    if (pulls.length < 100) return states;
  }
}
