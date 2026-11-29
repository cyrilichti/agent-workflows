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
};

export type CleanupDelivery = CleanupRepository & {
  request: string;
  branch: string;
  target: string;
  defaultBranch: string;
  sha: string;
};

const deliveryAdapters = [github, gitlab];

export function readCleanupDelivery<T>(provider: ItemProvider, id: string,
  identifyClone: (repository: CleanupRepository) => T,
): { delivery: CleanupDelivery; clone: T } {
  const item = readItem(provider, id);
  if (item.request_backlinks.length !== 1) throw new Error('Expected one delivery backlink.');
  const url = new URL(item.request_backlinks[0]!);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid delivery backlink.');
  }
  for (const adapter of deliveryAdapters) {
    const match = adapter.matchDelivery(url.pathname);
    if (!match) continue;
    const clone = identifyClone({ provider: adapter.provider, host: url.host, repository: match[1]! });
    const delivery = adapter.readDelivery(url, match[1]!, match[2]!);
    if (!/^[0-9a-f]{40,64}$/.test(delivery.sha) || !delivery.branch || !delivery.defaultBranch ||
        !delivery.target || [delivery.target, delivery.defaultBranch].includes(delivery.branch)) {
      throw new Error('Cannot identify the delivered source ref.');
    }
    return { delivery, clone };
  }
  throw new Error('Unsupported delivery backlink.');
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
