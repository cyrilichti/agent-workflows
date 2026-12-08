import { api } from '../cleanup-request.ts';
import type { CleanupDelivery, CleanupRepository, RequestState } from '../../commands/cleanup-remote.ts';

export const provider = 'gitlab' as const;

type Merge = {
  iid: number; state: string; source_project_id: number | null;
  target_project_id: number; source_branch: string; target_branch: string; sha: string;
};
type Project = { id: number; path_with_namespace: string; default_branch: string };

export function matchDelivery(pathname: string): RegExpExecArray | null {
  return /^\/([\w.-]+(?:\/[\w.-]+)+)\/-\/merge_requests\/(\d+)\/?$/.exec(pathname);
}

function mergeState(merge: Merge): RequestState {
  if (merge.state === 'opened' || merge.state === 'locked') return 'open';
  if (merge.state === 'closed' || merge.state === 'merged') return merge.state;
  throw new Error('Cannot verify merge request state.');
}

export function readDelivery(url: URL, repository: string, number: string): CleanupDelivery {
  const projectPath = encodeURIComponent(repository);
  const merge = api<Merge>('glab', url.host, `projects/${projectPath}/merge_requests/${number}`);
  if (merge.iid !== Number(number) || !merge.source_project_id || !merge.target_project_id) {
    throw new Error('Cannot verify the merge request source repository.');
  }
  const project = api<Project>('glab', url.host, `projects/${merge.source_project_id}`);
  if (project.id !== merge.source_project_id || !project.path_with_namespace || !project.default_branch ||
      (merge.source_project_id === merge.target_project_id && project.path_with_namespace !== repository)) {
    throw new Error('Cannot verify the merge request source repository.');
  }
  return { provider, host: url.host, repository: project.path_with_namespace, repositoryId: project.id,
    request: url.href, state: mergeState(merge), branch: merge.source_branch, target: merge.target_branch,
    defaultBranch: project.default_branch, sha: merge.sha };
}

export function requestsForBranch(source: CleanupRepository, branch: string): RequestState[] {
  const id = source.repositoryId ?? api<Project>('glab', source.host,
    `projects/${encodeURIComponent(source.repository)}`).id;
  if (!id) throw new Error('Cannot verify the source project.');
  const filter = `scope=all&source_branch=${encodeURIComponent(branch)}&per_page=100`;
  const states: RequestState[] = [];
  for (let page = 1; ; page++) {
    const merges = api<Merge[]>('glab', source.host, `merge_requests?${filter}&page=${page}`);
    if (!Array.isArray(merges)) throw new Error('Cannot verify merge requests for the source branch.');
    for (const merge of merges) {
      if (merge.source_project_id === id && merge.source_branch === branch) states.push(mergeState(merge));
    }
    if (merges.length < 100) return states;
  }
}
