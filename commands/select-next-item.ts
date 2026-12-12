import { join, dirname, basename } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';

type SelectedItem = { name: string; id: string; url: string; list: string };

type Candidate = {
  name: string;
  id: string;
  url: string;
  list: string | null;
  category: 'waiting' | 'review' | null;
  labels: string[];
  blocked: boolean;
  updatedAt: number;
};

function selectNext(candidates: Candidate[], limit: number): SelectedItem[] {
  const eligible = candidates.filter(candidate => {
    if (candidate.blocked || !candidate.labels.includes('agent-planned')) {
      return false;
    }
    if (candidate.category !== 'waiting' && candidate.category !== 'review') {
      return false;
    }
    if (candidate.category === 'review' && candidate.labels.includes('agent-inspected')) {
      return false;
    }
    if (!Number.isSafeInteger(candidate.updatedAt)) {
      throw new Error('Invalid eligible task timestamp');
    }
    return true;
  }).sort((left, right) => left.updatedAt - right.updatedAt);

  const selected: SelectedItem[] = [];
  const ids = new Set<string>();
  for (const { name, id, url, list } of eligible) {
    if (ids.has(id)) continue;
    if (!list) throw new Error('Selected item has no destination');
    selected.push({ name, id, url, list });
    ids.add(id);
    if (selected.length === limit) break;
  }
  return selected;
}

const parent = dirname(import.meta.dirname);
const root = basename(parent) === '.agents' ? dirname(parent) : parent;
const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
process.chdir(root);
const adapter: { fetchCandidates(): Candidate[] } = await import(`../providers/${provider}/select-next-item.ts`);
const batch = process.argv[2] === '--batch';
const items = selectNext(adapter.fetchCandidates(), batch ? 2 : 1);
const result = batch ? { items } : items[0] ?? { status: 'no eligible item' };
process.stdout.write(`${JSON.stringify(result)}\n`);
