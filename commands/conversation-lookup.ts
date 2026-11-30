import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProcessGroupService } from '../src/core/services/process-group.service.ts';
import { listItems as listClickUp } from '../providers/clickup/read-item.ts';
import { listItems as listLinear } from '../providers/linear/read-item.ts';
import { readRepository as readGitHub } from '../providers/github/read-request.ts';
import { readRepository as readGitLab } from '../providers/gitlab/read-request.ts';
import type { ConversationProject } from './conversation-projects.ts';
import { normalizeItemReference, readItem } from './read-item.ts';
import { requireVersionProvider, resolveItemProvider } from './resolve-item-provider.ts';
import { readVersionRequest } from './resolve-request.ts';
import { resolveVersionRepository } from './resolve-version-repository.ts';
import { searchItems } from './search-items.ts';

export const lookupOperations = [
  'files', 'search-code', 'file', 'git-status', 'local-branches', 'item', 'item-search', 'item-list',
  'repository', 'branches', 'request', 'requests',
] as const;
export type LookupOperation = typeof lookupOperations[number];
export type Lookup = { project: string; operation: LookupOperation; value?: string };
export type LookupResult = { status: 'found' | 'empty' | 'error'; evidence?: string };

function git(root: string, args: string[], emptyOnNoMatch = false): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  try {
    return execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false',
      '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    if (emptyOnNoMatch && (error as { status?: number }).status === 1) return '';
    throw error;
  }
}

function trackedFile(root: string, path: string): string {
  if (!path || path.startsWith(':') || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Supply a tracked, repository-relative path.');
  }
  const index = git(root, ['ls-files', '--stage', '-z', '--', path]);
  if (!/^100(?:644|755) [a-f0-9]+ 0\t/.test(index) || index.slice(index.indexOf('\t') + 1) !== path + '\0') {
    return '';
  }
  const contents = git(root, ['cat-file', 'blob', ':' + path]);
  return contents.includes('\0') ? '' : contents;
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' && key in value
    ? (value as Record<string, unknown>)[key] : undefined;
}

function itemEvidence(project: ConversationProject, lookup: Lookup) {
  const provider = resolveItemProvider(join(project.path, 'agent-workflows.yaml'));
  const destination = project.itemDestination;
  const validLinear = provider === 'linear' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(destination ?? '');
  const validClickUp = provider === 'clickup' && /^\d+$/.test(destination ?? '');
  if (!destination || !(validLinear || validClickUp)) {
    throw new Error('No approved ticket destination.');
  }
  if (lookup.operation === 'item-search') return searchItems(provider, lookup.value!, destination);
  if (lookup.operation === 'item-list') return provider === 'linear' ? listLinear(destination) : listClickUp(destination);
  const reference = normalizeItemReference(provider, lookup.value!);
  if (!/^[\w][\w-]*$/.test(reference)) throw new Error('Invalid ticket reference.');
  const item = readItem(provider, reference);
  const itemScope = field(item.destination, provider === 'linear' ? 'project' : 'list');
  if (String(field(itemScope, 'id')) !== destination) throw new Error('Ticket outside the approved destination.');
  return {
    id: item.identifier ?? item.id, title: item.title, url: item.url, status: item.status,
    closed: item.closed, description: item.description.slice(0, 3_000),
    comments: item.comments.slice(-3).map(comment => comment.body.slice(0, 500)),
  };
}

function versionEvidence(project: ConversationProject, lookup: Lookup) {
  const provider = requireVersionProvider(join(project.path, 'agent-workflows.yaml'));
  if (!project.remote) throw new Error('No approved remote repository.');
  const repository = resolveVersionRepository(project.remote, provider);
  const segments = 'owner' in repository ? [repository.owner, repository.repo] : repository.path.split('/');
  if (!/^[\w.-]+(?::\d+)?$/.test(repository.host) || segments.length < 2 ||
    segments.some(segment => !segment || segment === '.' || segment === '..' || !/^[\w.-]+$/.test(segment))) {
    throw new Error('Invalid approved remote repository.');
  }
  if (lookup.operation === 'request') {
    const request = Number(lookup.value);
    if (!/^\d+$/.test(lookup.value ?? '') || !Number.isSafeInteger(request) || request < 1) {
      throw new Error('Supply the request number.');
    }
    return readVersionRequest(provider, repository, request, 'delivery_state');
  }
  const resource = lookup.operation as 'repository' | 'branches' | 'requests';
  const branch = resource === 'branches' ? lookup.value?.trim() : undefined;
  if (branch && branch.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Invalid branch name.');
  }
  const result = 'owner' in repository ? readGitHub(repository, resource, branch) : readGitLab(repository, resource, branch);
  if (branch) return { name: field(result, 'name'), commit: field(field(result, 'commit'), 'sha') ?? field(field(result, 'commit'), 'id') };
  if (resource === 'repository') {
    return {
      name: field(result, 'full_name') ?? field(result, 'path_with_namespace'),
      defaultBranch: field(result, 'default_branch'),
      description: field(result, 'description'), url: field(result, 'html_url') ?? field(result, 'web_url'),
    };
  }
  if (!Array.isArray(result)) throw new Error('Invalid version provider response.');
  return resource === 'branches' ? result.map(branch => field(branch, 'name')) : result.map(request => ({
    number: field(request, 'number') ?? field(request, 'iid'), title: field(request, 'title'),
    state: field(request, 'state'), url: field(request, 'html_url') ?? field(request, 'web_url'),
  }));
}

export function collectEvidence(project: ConversationProject, lookup: Lookup): LookupResult {
  try {
    const value = lookup.value ?? '';
    if (value.includes('\0') || value.length > 300) return { status: 'error' };
    let data: unknown;
    switch (lookup.operation) {
      case 'files': data = git(project.path, ['ls-files']); break;
      case 'search-code':
        if (!value.trim()) return { status: 'error' };
        data = git(project.path, ['grep', '--cached', '-I', '-n', '-F', '-m', '3', '-e', value, '--'], true);
        break;
      case 'file': data = trackedFile(project.path, value); break;
      case 'git-status':
        data = git(project.path, ['status', '--short', '--branch', '--untracked-files=normal', '--ignore-submodules=all']);
        break;
      case 'local-branches': data = git(project.path, ['branch', '--list', '--no-color', '--no-column']); break;
      case 'item':
      case 'item-search':
        if (!value.trim()) return { status: 'error' };
        data = itemEvidence(project, lookup); break;
      case 'item-list': data = itemEvidence(project, lookup); break;
      case 'repository':
      case 'branches':
      case 'request':
      case 'requests': data = versionEvidence(project, lookup); break;
      default: return { status: 'error' };
    }
    const evidence = typeof data === 'string' ? data : JSON.stringify(data);
    return !evidence?.trim() || evidence === '[]' || evidence === 'null'
      ? { status: 'empty' } : { status: 'found', evidence: evidence.slice(0, 3_000) };
  } catch {
    return { status: 'error' };
  }
}

export function runLookup(project: ConversationProject, lookup: Lookup, deadline: number): Promise<LookupResult> {
  const remaining = Math.min(8_000, deadline - Date.now());
  if (remaining <= 0) return Promise.resolve({ status: 'error' });
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    detached: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  return new Promise(resolve => {
    let output = '';
    const fail = () => {
      new ProcessGroupService().terminate(child);
      resolve({ status: 'error' });
    };
    const timeout = setTimeout(fail, remaining);
    child.stdin.on('error', fail);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      if (output.length > 20_000) fail();
    });
    child.on('error', fail);
    child.on('close', code => {
      clearTimeout(timeout);
      try {
        resolve(code === 0 ? JSON.parse(output) as LookupResult : { status: 'error' });
      } catch {
        resolve({ status: 'error' });
      }
    });
    child.stdin.end(JSON.stringify({ project, lookup }));
  });
}

if (import.meta.main) {
  const { project, lookup } = JSON.parse(readFileSync(0, 'utf8')) as {
    project: ConversationProject; lookup: Lookup;
  };
  process.stdout.write(JSON.stringify(collectEvidence(project, lookup)));
}
