import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';
import { readItem, type WorkItem } from './read-item.ts';
import { resolveExistingItem } from './resolve-existing-item.ts';
import { requestRepositoryForProject, readVersionRequest } from './resolve-request.ts';
import * as github from '../providers/github/read-request.ts';
import * as gitlab from '../providers/gitlab/read-request.ts';

export function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function ref(root: string, name: string): string | undefined {
  const result = spawnSync('git', ['rev-parse', '--verify', `${name}^{commit}`], { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}
export function selectCommit(root: string, local?: string, remote?: string, choice?: string) {
  if (!local && !remote) throw new Error('Neither source branch reference is available.');
  if (!local || !remote || local === remote) return { status: 'resolved' as const, sha: local ?? remote! };
  const ancestor = (a: string, b: string) => {
    const result = spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: root });
    if (result.status !== 0 && result.status !== 1) throw new Error('Cannot compare source history.');
    return result.status === 0;
  };
  if (ancestor(local, remote)) return { status: 'resolved' as const, sha: remote };
  if (ancestor(remote, local)) return { status: 'resolved' as const, sha: local };
  if (choice === local || choice === remote) return { status: 'resolved' as const, sha: choice };
  return { status: 'choice_required' as const, reason: 'Source branch histories diverge.', options: [local, remote] };
}
export function resolveBranch(root: string, source: string, branch: string, choice?: string) {
  git(root, 'check-ref-format', `refs/heads/${branch}`);
  if (!source || source.startsWith('-')) throw new Error('Source repository unavailable.');
  const local = ref(root, `refs/heads/${branch}`);
  // ls-remote distinguishes a missing branch from an unavailable source. Fetch
  // the advertised object without touching FETCH_HEAD or any branch reference.
  const advertised = git(root, 'ls-remote', '--heads', '--', source, `refs/heads/${branch}`);
  const remote = advertised.split('\n').find(line => line.endsWith(`\trefs/heads/${branch}`))?.split('\t')[0];
  if (remote) git(root, 'fetch', '--no-tags', '--no-write-fetch-head', '--', source, remote);
  return { ...selectCommit(root, local, remote, choice), local_sha: local, remote_sha: remote };
}
export function previewRequests(item: WorkItem, candidates: { request_id: number; state: string }[], requestId?: number) {
  const open = candidates.filter(request => request.state === 'open');
  if (requestId !== undefined) {
    const selected = open.find(request => request.request_id === requestId);
    if (!selected) throw new Error('Selected request is not an open request linked to this item.');
    return selected;
  }
  if (!open.length) throw new Error(`Item ${item.id} has no linked open request.`);
  if (open.length > 1) return { status: 'choice_required' as const, options: open };
  return open[0]!;
}
export function requirePreviewStatus(item: Pick<WorkItem, 'closed'>, status: {category: string; name: string}) {
  if (item.closed !== false || !(status.category === 'active' || status.category === 'review' || /\b(review|revue|examen)\b/i.test(status.name))) {
    throw new Error('Preview requires an in-progress or in-review item.');
  }
}
export async function resolvePreview(root: string, input: { item: string; request_id?: number; commit?: string }) {
  const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
  if (provider !== 'linear' && provider !== 'clickup') throw new Error('Unsupported item provider.');
  const item = readItem(provider, resolveExistingItem(provider, input.item));
  const adapter = await import(`../providers/${provider}/transition-item-status.ts`);
  const { current_status: status } = adapter.readStatuses(item.id, item);
  requirePreviewStatus(item, status);
  const { provider: version, repository } = requestRepositoryForProject(root);
  const ids = new Set<number>();
  for (const link of item.request_backlinks) {
    const id = version === 'github' ? github.backlinkRequestId(link, repository as any) : gitlab.backlinkRequestId(link, repository as any);
    if (id !== undefined) ids.add(id);
  }
  const requests = [...ids].map(id => readVersionRequest(version, repository, id, 'preview'));
  const selection = previewRequests(item, requests, input.request_id);
  if ('status' in selection) return selection;
  const request = requests.find(request => request.request_id === selection.request_id)!;
  const source = 'source_repository_url' in request ? request.source_repository_url : undefined;
  if (typeof source !== 'string') throw new Error('Source repository unavailable.');
  const result = resolveBranch(root, source, request.source_branch, input.commit);
  return { ...result, item, request };
}
if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    console.log(JSON.stringify(await resolvePreview(root, JSON.parse(readFileSync(0, 'utf8')))));
  } catch (error) {
    console.log(JSON.stringify({ status: 'failed', stage: 'resolve_preview', reason: (error as Error).message }));
    process.exitCode = 1;
  }
}
