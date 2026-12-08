import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { branchClone, branchEligibility, branches, configuredClones, protectedBranch, remoteDefault,
  remoteTip, removeExtraWorktrees, removeLocalBranch, removeRemoteBranch, resetPrimaryCheckout, worktrees,
  type LocalBranch } from './cleanup-clone.ts';
import { branchRequests, cleanupWindow, completedItems, deliveryEndpoint, deliveryLinks,
  resolveDelivery, sourceKey, type CleanupDelivery } from './cleanup-remote.ts';
import { readItem, type ItemProvider } from './read-item.ts';
import { cleanSandboxes } from './cleanup-sandbox.ts';
import { itemCompletion as linearCompletion } from '../providers/linear/cleanup-items.ts';
import { itemCompletion as clickupCompletion } from '../providers/clickup/cleanup-items.ts';
import { requireVersionProvider, resolveItemProvider } from './resolve-item-provider.ts';

type Pending = { items: string[]; requests: string[] };
type Result = { resource: string; outcome?: string; reason?: string };

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readPending(file: string): Pending {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Pending;
    if (![value.items, value.requests].every(list => Array.isArray(list) && list.every(entry => typeof entry === 'string'))) {
      throw new Error('Invalid cleanup retry state.');
    }
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { items: [], requests: [] };
    throw error;
  }
}

function persist(file: string, pending: Pending): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(pending), { mode: 0o600 });
  renameSync(temporary, file);
}

function cleanRemote(provider: ItemProvider, pending: Pending, path: string, results: Result[]) {
  const links = new Set(pending.requests);
  pending.items = pending.items.filter(id => {
    try {
      for (const link of deliveryLinks(readItem(provider, id))) links.add(link);
      return false;
    } catch (error) {
      results.push({ resource: id, reason: reason(error) });
      return true;
    }
  });
  pending.requests = [...links];

  const sources = new Map<string, CleanupDelivery[]>();
  for (const request of pending.requests) {
    try {
      const delivery = resolveDelivery(request);
      const key = sourceKey(delivery, delivery.branch);
      const matches = sources.get(key) ?? [];
      matches.push(delivery);
      sources.set(key, matches);
    } catch (error) {
      results.push({ resource: request, reason: reason(error) });
    }
  }

  const completed = new Map<string, CleanupDelivery>();
  const open = new Set<string>();
  for (const [key, matches] of sources) {
    const delivery = matches[0]!;
    const { branch, request } = delivery;
    if (matches.some(match => match.state === 'open')) {
      open.add(key);
      results.push({ resource: request, outcome: 'open' });
      continue;
    }
    try {
      const endpoint = { path, pushUrl: deliveryEndpoint(delivery) };
      if (protectedBranch(branch, delivery.defaultBranch) || protectedBranch(branch, remoteDefault(endpoint))) {
        results.push({ resource: request, outcome: 'protected' });
        continue;
      }
      const tip = remoteTip(endpoint, branch);
      if (tip !== undefined) {
        const active = matches.some(match => branchRequests(match, branch, match.request).includes('open'));
        if (active) {
          open.add(key);
          results.push({ resource: request, outcome: 'open' });
          continue;
        }
        removeRemoteBranch(endpoint, branch, tip);
      }
      completed.set(key, delivery);
      results.push({ resource: request, outcome: tip === undefined ? 'remote absent' : 'remote removed' });
    } catch (error) {
      results.push({ resource: request, reason: reason(error) });
    }
  }
  return { sources, completed, open };
}

function cleanLocal(
  root: string, delivery: ReturnType<typeof cleanRemote>, pending: Pending, results: Result[],
): void {
  const paths = configuredClones();
  const version = paths.length ? requireVersionProvider(join(root, 'agent-workflows.yaml')) : undefined;
  const retained = new Set<string>();
  const checkouts: { path: string; branch: LocalBranch }[] = [];
  const defaults = new Map<string, string>();
  const now = Date.now();
  let incomplete = false;

  function reconcile(path: string, branch: LocalBranch, primary: boolean): void {
    if (branch.name === 'main' || branch.name === 'master') return;
    const resource = `${path}:${branch.name}`;
    let key: string | undefined;
    try {
      const { clone, source } = branchClone(path, branch.name, version!);
      key = sourceKey(source, branch.name);
      if (delivery.sources.has(key) && !delivery.completed.has(key)) {
        retained.add(key);
        return;
      }
      let defaultBranch = defaults.get(clone.pushUrl);
      if (!defaultBranch) {
        defaultBranch = remoteDefault(clone);
        defaults.set(clone.pushUrl, defaultBranch);
      }
      const decision = branchEligibility(clone, source, branch, {
        primary, closed: delivery.completed.has(key), open: delivery.open.has(key), now, defaultBranch,
      });
      if (decision.remote === 'removed') results.push({ resource, outcome: 'remote removed' });
      if (decision.eligible && removeExtraWorktrees(path, branch)) {
        const removed = primary ? resetPrimaryCheckout(clone, branch, defaultBranch) : removeLocalBranch(path, branch);
        if (removed) {
          results.push({ resource, outcome: 'local removed' });
          return;
        }
      }
      retained.add(key);
    } catch (error) {
      incomplete = true;
      if (key) retained.add(key);
      results.push({ resource, reason: reason(error) });
    }
  }

  for (const path of paths) {
    try {
      const active = worktrees(path)[0]?.branch;
      for (const branch of branches(path)) {
        if (branch.name === active) checkouts.push({ path, branch });
        else reconcile(path, branch, false);
      }
    } catch (error) {
      incomplete = true;
      results.push({ resource: path, reason: reason(error) });
    }
  }
  for (const { path, branch } of checkouts) reconcile(path, branch, true);

  if (!incomplete) {
    const finished = new Set<string>();
    for (const key of delivery.completed.keys()) {
      if (!retained.has(key)) {
        for (const match of delivery.sources.get(key) ?? []) finished.add(match.request);
      }
    }
    pending.requests = pending.requests.filter(request => !finished.has(request));
  }
}

function main(action: string | undefined, args: string[]) {
  const parent = dirname(import.meta.dirname);
  const root = basename(parent) === '.agents' ? dirname(parent) : parent;
  const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
  if (provider !== 'linear' && provider !== 'clickup') throw new Error('Expected an active Linear or ClickUp provider.');

  if (action === 'select') {
    const [from = '', until = '', activation = ''] = args;
    return { provider, items: completedItems(provider, cleanupWindow(from, until, activation)) };
  }
  if (action !== 'clean') throw new Error('Specify select or clean.');

  const selection = JSON.parse(args[0] ?? '') as { provider: string; items: string[] };
  if (selection.provider !== provider) throw new Error('The item provider changed after selection.');
  if (!Array.isArray(selection.items) || !selection.items.every(id => typeof id === 'string')) {
    throw new Error('Expected a list of selected items.');
  }
  const owner = createHash('sha256').update(root).digest('hex').slice(0, 20);
  const file = join(homedir(), '.cache', 'agent-workflows', `cleanup-${owner}-${provider}.json`);
  const pending = readPending(file);
  pending.items = [...new Set([...pending.items, ...selection.items])];
  persist(file, pending);

  const results: Result[] = [];
  const delivery = cleanRemote(provider, pending, root, results);
  persist(file, pending);
  results.push(...cleanSandboxes(provider === 'linear' ? linearCompletion : clickupCompletion));
  cleanLocal(root, delivery, pending, results);
  persist(file, pending);
  const error = results.flatMap(result => result.reason ? [`${result.resource}: ${result.reason}`] : []).join('\n');
  return { results, error: error || undefined };
}

try {
  const [action, ...args] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(main(action, args)));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: reason(error) }));
}
