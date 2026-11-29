import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { readRequest as readGitHubRequest } from '../providers/github/read-request.ts';
import { readRequest as readGitLabRequest } from '../providers/gitlab/read-request.ts';
import { resolveConfiguredProvider } from './resolve-item-provider.ts';
import { resolveVersionRepository } from './resolve-version-repository.ts';
import type { GitHubRepository, GitLabRepository } from './resolve-version-repository.ts';
import type { ReadFields } from '../providers/github/read-request.ts';

function githubBacklinkId(value: string, repository: GitHubRepository): number | undefined {
  const url = new URL(value);
  const path = url.pathname.split('/').filter(Boolean);
  if (url.host === repository.host && path.length === 4 &&
      path[0] === repository.owner && path[1] === repository.repo && path[2] === 'pull' &&
      /^\d+$/.test(path[3]!)) {
    return Number(path[3]);
  }
  return undefined;
}

function gitlabBacklinkId(value: string, repository: GitLabRepository): number | undefined {
  const url = new URL(value);
  const path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const segments = repository.path.split('/');
  if (url.host === repository.host && path.length === segments.length + 3 &&
      segments.every((part, index) => path[index] === part) &&
      path[segments.length] === '-' && path[segments.length + 1] === 'merge_requests' &&
      /^\d+$/.test(path[segments.length + 2]!)) {
    return Number(path[segments.length + 2]);
  }
  return undefined;
}

export function requestIdFromUrl(provider: 'github' | 'gitlab',
  repository: GitHubRepository | GitLabRepository, url: string): number | undefined {
  return provider === 'github'
    ? githubBacklinkId(url, repository as GitHubRepository)
    : gitlabBacklinkId(url, repository as GitLabRepository);
}

export function resolveRequest(
  provider: 'github' | 'gitlab',
  repository: GitHubRepository | GitLabRepository,
  requestId: number | undefined,
  backlinks: string[],
  expectedBranch: string | undefined,
  fields?: ReadFields,
  allowedStates: readonly string[] = ['open'],
) {
  const ids = new Set<number>();
  if (requestId !== undefined) {
    ids.add(requestId);
  } else {
    for (const backlink of backlinks) {
      try {
        const id = requestIdFromUrl(provider, repository, backlink);
        if (id !== undefined) {
          ids.add(id);
        }
      } catch {
        // Ignore backlinks that are not request URLs.
      }
    }
  }
  if (ids.size !== 1) {
    throw new Error('Supply the exact pull request number or merge request IID.');
  }
  const id = [...ids][0]!;
  const request = provider === 'github'
    ? readGitHubRequest(repository as GitHubRepository, id, fields)
    : readGitLabRequest(repository as GitLabRepository, id, fields);
  if (!allowedStates.includes(request.state)) {
    throw new Error(`Request ${id} is ${request.state}.`);
  }
  if (expectedBranch && request.source_branch !== expectedBranch) {
    throw new Error(`Request ${id} uses ${request.source_branch}, expected ${expectedBranch}.`);
  }
  return request;
}

function git(root: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim());
  }
  return result.stdout.trim();
}

function gitConfig(root: string, key: string): string | undefined {
  const result = spawnSync('git', ['config', '--get', key], { cwd: root, encoding: 'utf8' });
  if (result.error) {
    throw result.error;
  }
  return result.status === 0 ? result.stdout.trim() || undefined : undefined;
}

export function requestPushRemoteForProject(root: string): string {
  const current = git(root, 'branch', '--show-current');
  const configured = gitConfig(root, `branch.${current}.pushRemote`) ||
    gitConfig(root, 'remote.pushDefault') || gitConfig(root, `branch.${current}.remote`);
  if (configured) {
    return configured;
  }
  const remotes = git(root, 'remote').split('\n').filter(Boolean);
  if (remotes.length !== 1) {
    throw new Error('Cannot identify the current push remote.');
  }
  return remotes[0]!;
}

export function requestRemoteForProject(root: string): string {
  return git(root, 'remote', 'get-url', '--push', requestPushRemoteForProject(root));
}

export function requestRepositoryForProject(root: string):
  { provider: 'github'; repository: GitHubRepository } |
  { provider: 'gitlab'; repository: GitLabRepository } {
  const provider = resolveConfiguredProvider(join(root, 'agent-workflows.yaml'), 'version');
  if (provider !== 'github' && provider !== 'gitlab') {
    throw new Error('Unsupported version provider.');
  }
  const remoteUrl = requestRemoteForProject(root);
  return provider === 'github'
    ? { provider, repository: resolveVersionRepository(remoteUrl, 'github') }
    : { provider, repository: resolveVersionRepository(remoteUrl, 'gitlab') };
}

export function resolveRequestForProject(
  root: string,
  requestId: number | undefined,
  backlinks: string[],
  expectedBranch: string | undefined,
  fields?: ReadFields,
  allowedStates: readonly string[] = ['open'],
) {
  const { provider, repository } = requestRepositoryForProject(root);
  return resolveRequest(provider, repository, requestId, backlinks, expectedBranch, fields,
    allowedStates);
}

if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    const input = JSON.parse(readFileSync(0, 'utf8')) as {
      request_backlinks?: string[]; request_id?: number; branch?: string;
      fields?: ReadFields;
    };
    const request = resolveRequestForProject(root, input.request_id,
      input.request_backlinks ?? [], input.branch, input.fields);
    process.stdout.write(`${JSON.stringify({
      status: 'resolved', request, branch: request.source_branch,
    })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({
      status: 'failed', stage: 'resolve_request',
      reason: error instanceof Error ? error.message : String(error),
    })}\n`);
    process.exitCode = 1;
  }
}
