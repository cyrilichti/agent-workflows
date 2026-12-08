import { api } from '../cleanup-request.ts';
import type { CleanupDelivery, CleanupRepository, RequestState } from '../../commands/cleanup-remote.ts';

export const provider = 'github' as const;

type Repository = { id: number; full_name: string; default_branch: string };
type Pull = {
  number: number; state: string; merged?: boolean; merged_at?: string | null;
  head: { ref: string; repo?: Repository | null };
  base: { repo: Repository };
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
    request: url.href, state: pullState(pull), branch: pull.head.ref, defaultBranch: source.default_branch };
}

type PullPage = {
  data?: { repository?: { nameWithOwner: string; ref?: { associatedPullRequests?: {
    nodes?: { state: string }[];
    pageInfo?: { hasNextPage: boolean; endCursor: string | null };
  } } } };
  errors?: unknown[];
};

export function requestsForBranch(source: CleanupRepository, branch: string): RequestState[] {
  const [owner, name] = source.repository.split('/');
  const query = `query CleanupPullRequests($owner: String!, $name: String!, $ref: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      ref(qualifiedName: $ref) {
        associatedPullRequests(first: 100, after: $after) {
          nodes { state }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }`;
  const fields = ['-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `ref=refs/heads/${branch}`];
  const states: RequestState[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const response: PullPage = api('gh', source.host, 'graphql', cursor ? [...fields, '-f', `after=${cursor}`] : fields);
    const repository = response.data?.repository;
    const connection = repository?.ref?.associatedPullRequests;
    if (response.errors?.length || repository?.nameWithOwner.toLowerCase() !== source.repository.toLowerCase() ||
        !Array.isArray(connection?.nodes) || !connection.pageInfo) {
      throw new Error('Cannot verify pull requests for the source branch.');
    }
    for (const { state } of connection.nodes) {
      const normalized = state.toLowerCase();
      if (normalized !== 'open' && normalized !== 'closed' && normalized !== 'merged') {
        throw new Error('Cannot verify pull request state.');
      }
      states.push(normalized);
    }
    cursor = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
    if (connection.pageInfo.hasNextPage && (!cursor || seen.has(cursor))) {
      throw new Error('Pull request pagination did not advance.');
    }
    if (cursor) seen.add(cursor);
  } while (cursor);
  return states;
}
