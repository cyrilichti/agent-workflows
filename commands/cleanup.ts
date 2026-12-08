import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { branchClone, branchEligibility, branches, configuredClones, protectedBranch, remoteDefault,
  remoteTip, removeExtraWorktrees, removeLocalBranch, removeRemoteBranch, resetPrimaryCheckout, worktrees,
  type LocalBranch } from './cleanup-clone.ts';
import { branchRequests, cleanupWindow, completedItems, deliveryEndpoint, deliveryLinks,
  resolveDelivery, sourceKey, type CleanupDelivery } from './cleanup-remote.ts';
import type { ItemProvider } from './read-item.ts';
import type { resolveItemContext } from './resolve-existing-item.ts';
import { cleanSandboxes } from './cleanup-sandbox.ts';
import { cleanupExpired, cleanupTimeout, setCleanupDeadline } from './cleanup-budget.ts';
import { tryLock, writeAtomic } from './conversation-files.ts';
import { itemCompletion as linearCompletion } from '../providers/linear/cleanup-items.ts';
import { itemCompletion as clickupCompletion } from '../providers/clickup/cleanup-items.ts';
import { requireVersionProvider, resolveItemProvider } from './resolve-item-provider.ts';

type Pending = { items: string[]; requests: string[]; retired: string[] };
type Result = { resource: string; outcome?: string; reason?: string };

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readPending(file: string): Pending {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Pending;
    value.retired ??= [];
    if (![value.items, value.requests, value.retired].every(list =>
      Array.isArray(list) && list.every(entry => typeof entry === 'string'))) {
      throw new Error('Invalid cleanup retry state.');
    }
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { items: [], requests: [], retired: [] };
    throw error;
  }
}

function readDeliveryLinks(provider: ItemProvider, id: string): string[] {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'resolve-existing-item.ts'), id], {
    encoding: 'utf8', timeout: cleanupTimeout(20_000), killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  const resolved = JSON.parse(result.stdout) as ReturnType<typeof resolveItemContext> | { status: 'failed'; reason: string };
  if (resolved.status === 'failed') throw new Error(resolved.reason);
  if (resolved.status !== 'resolved' || resolved.provider !== provider) {
    throw new Error('Cannot resolve the selected delivery ticket.');
  }
  return deliveryLinks(resolved.item);
}

function cleanRemote(provider: ItemProvider, pending: Pending, path: string, start: number, results: Result[]) {
  const links = new Set(pending.requests);
  const deferredItems: string[] = [];
  const failedItems: string[] = [];
  setCleanupDeadline(start + 35_000);
  for (const id of pending.items) {
    if (cleanupExpired()) {
      deferredItems.push(id);
      continue;
    }
    try {
      for (const link of readDeliveryLinks(provider, id)) links.add(link);
    } catch (error) {
      results.push({ resource: id, reason: reason(error) });
      failedItems.push(id);
    }
  }
  pending.items = [...deferredItems, ...failedItems];
  if (deferredItems.length) results.push({ resource: 'items', reason: 'Item lookup time budget exhausted.' });

  const sources = new Map<string, CleanupDelivery[]>();
  const deferredRequests: string[] = [];
  const attemptedRequests: string[] = [];
  setCleanupDeadline(start + 70_000);
  for (const request of links) {
    if (cleanupExpired()) {
      deferredRequests.push(request);
      continue;
    }
    attemptedRequests.push(request);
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
  const allDeferred = new Set(deferredRequests);
  const protectedRequests = new Set<string>();
  setCleanupDeadline(start + 105_000);
  let version: CleanupDelivery['provider'] | undefined;
  let paths: string[] = [];
  if (sources.size) {
    try {
      version = requireVersionProvider(join(path, 'agent-workflows.yaml'));
      paths = configuredClones();
    } catch { /* The verified source URL remains available without a local clone. */ }
  }
  for (const [key, matches] of sources) {
    if (cleanupExpired()) {
      matches.forEach(match => allDeferred.add(match.request));
      continue;
    }
    const delivery = matches[0]!;
    const { branch, request } = delivery;
    if (matches.some(match => match.state === 'open')) {
      open.add(key);
      results.push({ resource: request, outcome: 'open' });
      continue;
    }
    try {
      let endpoint = { path, pushUrl: deliveryEndpoint(delivery) };
      if (version) {
        for (const clonePath of paths) {
          try {
            const candidate = branchClone(clonePath, branch, version);
            if (sourceKey(candidate.source, branch) !== key) continue;
            endpoint = candidate.clone;
            break;
          } catch { /* This clone cannot provide an endpoint for the verified source. */ }
        }
      }
      if (protectedBranch(branch, delivery.defaultBranch) || protectedBranch(branch, remoteDefault(endpoint))) {
        matches.forEach(match => protectedRequests.add(match.request));
        results.push({ resource: request, outcome: 'protected' });
        continue;
      }
      const tip = remoteTip(endpoint, branch);
      if (tip !== undefined) {
        const active = branchRequests(delivery, branch).includes('open');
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
  pending.requests = [...allDeferred, ...attemptedRequests.filter(request =>
    !allDeferred.has(request) && !protectedRequests.has(request))];
  if (allDeferred.size) results.push({ resource: 'remote branches', reason: 'Remote cleanup time budget exhausted.' });
  return { sources, completed, open };
}

function cleanLocal(
  root: string, delivery: ReturnType<typeof cleanRemote>, pending: Pending, results: Result[],
  start: number, persist: () => void,
): void {
  const paths = configuredClones();
  const version = paths.length ? requireVersionProvider(join(root, 'agent-workflows.yaml')) : undefined;
  const retained = new Set<string>();
  const retired = new Set(pending.retired);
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
        primary, closed: delivery.completed.has(key) || retired.has(key), open: delivery.open.has(key),
        now, defaultBranch, rememberClosed: () => {
          if (!retired.has(key!)) {
            retired.add(key!);
            pending.retired = [...retired];
            persist();
          }
        },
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
    if (cleanupExpired()) {
      incomplete = true;
      break;
    }
    try {
      const active = worktrees(path)[0]?.branch;
      for (const branch of branches(path)) {
        if (branch.name === active) checkouts.push({ path, branch });
        else if (!cleanupExpired()) reconcile(path, branch, false);
        else incomplete = true;
      }
    } catch (error) {
      incomplete = true;
      results.push({ resource: path, reason: reason(error) });
    }
  }
  if (cleanupExpired()) results.push({ resource: 'local branches', reason: 'Local branch cleanup time budget exhausted.' });
  setCleanupDeadline(start + 270_000);
  for (const { path, branch } of checkouts) {
    if (cleanupExpired()) {
      results.push({ resource: 'primary checkouts', reason: 'Primary checkout cleanup time budget exhausted.' });
      incomplete = true;
      break;
    }
    reconcile(path, branch, true);
  }

  if (!incomplete) {
    pending.retired = [...retired].filter(key => retained.has(key));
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
  const start = performance.now();
  const parent = dirname(import.meta.dirname);
  const root = basename(parent) === '.agents' ? dirname(parent) : parent;
  const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
  if (provider !== 'linear' && provider !== 'clickup') throw new Error('Expected an active Linear or ClickUp provider.');

  if (action === 'select') {
    setCleanupDeadline(start + 265_000);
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
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const release = tryLock(dirname(file), basename(file));
  if (!release) throw new Error('Another cleanup cycle is in progress.');
  try {
    const pending = readPending(file);
    const persist = () => writeAtomic(file, JSON.stringify(pending));
    pending.items = [...new Set([...pending.items, ...selection.items])];
    persist();

    const results: Result[] = [];
    const delivery = cleanRemote(provider, pending, root, start, results);
    persist();
    setCleanupDeadline(start + 165_000);
    try {
      results.push(...cleanSandboxes(provider === 'linear' ? linearCompletion : clickupCompletion));
    } catch (error) {
      results.push({ resource: 'sandboxes', reason: reason(error) });
    }
    setCleanupDeadline(start + 230_000);
    try {
      cleanLocal(root, delivery, pending, results, start, persist);
    } catch (error) {
      results.push({ resource: 'local clones', reason: reason(error) });
    }
    persist();
    const error = results.flatMap(result => result.reason ? [`${result.resource}: ${result.reason}`] : []).join('\n');
    return { results, error: error || undefined };
  } finally {
    release();
  }
}

try {
  const [action, ...args] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(main(action, args)));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: reason(error) }));
}
