import * as github from '../providers/github/cleanup-request.ts';
import * as gitlab from '../providers/gitlab/cleanup-request.ts';
import { completedItems as linear } from '../providers/linear/cleanup-items.ts';
import { completedItems as clickup } from '../providers/clickup/cleanup-items.ts';
import { readItem } from './read-item.ts';
import type { ItemProvider } from './read-item.ts';

export type CleanupRepository = {
  provider: 'github' | 'gitlab';
  host: string;
  repository: string;
  repositoryId?: number;
};

export type RequestState = 'open' | 'closed' | 'merged';

export type CleanupDelivery = CleanupRepository & {
  request: string;
  state: RequestState;
  branch: string;
  target: string;
  defaultBranch: string;
  sha: string;
};

const deliveryAdapters = [github, gitlab];

function requestReference(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.protocol !== 'https:' || url.username || url.password) return;
  for (const adapter of deliveryAdapters) {
    const match = adapter.matchDelivery(url.pathname);
    if (match) {
      const repository = match[1]!;
      const number = String(Number(match[2]));
      url.search = '';
      url.hash = '';
      const name = adapter.provider === 'github' ? repository.toLowerCase() : repository;
      return { adapter, url, repository, number, key: `${adapter.provider}:${url.host}/${name}#${number}` };
    }
  }
}

export function deliveryLinks(item: Pick<ReturnType<typeof readItem>, 'request_backlinks' | 'comments'>): string[] {
  if (item.request_backlinks.length !== 1) throw new Error('Expected one delivery backlink.');
  const primary = requestReference(item.request_backlinks[0]!);
  if (!primary) throw new Error('Invalid delivery backlink.');
  const refs = new Map([[primary.key, primary.url.href]]);
  for (const { body } of item.comments) {
    if (!/^(?:#{1,6}\s+)?(?:inspect result|done result|work result|delivery result|results?|résultats?|livraison)\b/im.test(body)) continue;
    for (const match of body.matchAll(/https:\/\/[^\s<>()\[\]"`]+/g)) {
      const ref = requestReference(match[0].replace(/[.,;:]+$/, ''));
      if (ref && (ref.url.host === primary.url.host || ['github.com', 'gitlab.com'].includes(ref.url.host))) {
        if (!refs.has(ref.key)) refs.set(ref.key, ref.url.href);
      }
    }
  }
  return [...refs.values()];
}

export function resolveDelivery(value: string): CleanupDelivery {
  const ref = requestReference(value);
  if (!ref) throw new Error('Unsupported delivery request.');
  const delivery = ref.adapter.readDelivery(ref.url, ref.repository, ref.number);
  if (!delivery.branch || !delivery.defaultBranch) throw new Error('Cannot identify the delivered source ref.');
  return delivery;
}

export function branchRequests(repository: CleanupRepository, branch: string, request?: string): RequestState[] {
  if (repository.provider === 'gitlab') return gitlab.requestsForBranch(repository, branch);
  const states = github.requestsForBranch(repository, branch);
  const target = request && requestReference(request)?.repository;
  if (target && target.toLowerCase() !== repository.repository.toLowerCase()) {
    states.push(...github.requestsForBranch(repository, branch, target));
  }
  return states;
}

export function sourceKey(source: CleanupRepository, branch: string): string {
  const repository = source.provider === 'github' ? source.repository.toLowerCase() : source.repository;
  return `${source.provider}:${source.host}/${repository}:refs/heads/${branch}`;
}

export function deliveryEndpoint(delivery: CleanupDelivery): string {
  if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(delivery.repository) ||
      delivery.repository.split('/').some(part => part === '.' || part === '..')) {
    throw new Error('Cannot verify the source repository Git URL.');
  }
  return new URL(`https://${delivery.host}/${delivery.repository}.git`).href;
}

export type CleanupWindow = { start: number; end: number };

export function cleanupWindow(start: string, end: string, activation: string): CleanupWindow {
  const times = [start, end, activation].map(value =>
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
      ? Date.parse(value) : NaN);
  const [lower, upper, cutoff] = times as [number, number, number];
  if (times.some(value => !Number.isFinite(value)) || lower >= upper ||
      upper - lower > 3_600_000 || upper > Date.now()) {
    throw new Error('Supply a completed cleanup interval of at most one hour and an activation timestamp.');
  }
  return { start: Math.min(upper, Math.max(lower, cutoff)), end: upper };
}

const itemAdapters = { linear, clickup };

export function completedItems(provider: ItemProvider, window: CleanupWindow): string[] {
  if (window.start === window.end) return [];
  return itemAdapters[provider](window, time => time >= window.start && time < window.end);
}
