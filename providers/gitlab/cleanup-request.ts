import { api } from '../cleanup-request.ts';
import type { CleanupDelivery } from '../../commands/cleanup-remote.ts';

export const provider = 'gitlab' as const;

export function matchDelivery(pathname: string): RegExpExecArray | null {
  return /^\/([\w.-]+(?:\/[\w.-]+)+)\/-\/merge_requests\/(\d+)\/?$/.exec(pathname);
}

export function readDelivery(url: URL, repository: string, number: string): CleanupDelivery {
  const projectPath = encodeURIComponent(repository);
  const merge = api<{
    iid: number; state: string; source_project_id: number | null;
    target_project_id: number; source_branch: string; target_branch: string; sha: string;
  }>('glab', url.host, `projects/${projectPath}/merge_requests/${number}`);
  if (merge.iid !== Number(number) || merge.state !== 'merged' || !merge.source_project_id ||
      merge.source_project_id !== merge.target_project_id) {
    throw new Error('Expected a merged merge request from the same repository.');
  }
  const project = api<{ id: number; path_with_namespace: string; default_branch: string }>(
    'glab', url.host, `projects/${merge.source_project_id}`);
  if (project.id !== merge.source_project_id || project.path_with_namespace !== repository) {
    throw new Error('Cannot verify the merge request source repository.');
  }
  return { provider: 'gitlab', host: url.host, repository, request: url.href,
    branch: merge.source_branch, target: merge.target_branch, defaultBranch: project.default_branch,
    sha: merge.sha };
}
