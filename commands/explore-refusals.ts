import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { applyItemLabel } from './apply-item-label.ts';
import { publishItemComment } from './publish-item-comment.ts';
import { readItem } from './read-item.ts';
import type { ItemProvider } from './read-item.ts';
import { resolveItemProvider } from './resolve-item-provider.ts';

const acceptance = 'Product Builder proposal accepted.';
type Feedback = { reference: string; decision: 'accept' | 'reject'; reason?: string };
type Refusal = { provider: ItemProvider; item_id: string; url: string; summary: string; reason?: string };
type Operations = { read: typeof readItem; label: typeof applyItemLabel;
  comment: typeof publishItemComment; close: (id: string) => void };

function closeItem(id: string) {
  const output = execFileSync(process.execPath, [join(import.meta.dirname, 'transition-item-status.ts')], {
    encoding: 'utf8', input: JSON.stringify({ item_id: id, target_status: 'closed' }),
  });
  const result = JSON.parse(output) as { status: string; resulting_status?: { category: string } };
  if (result.status !== 'transitioned' || result.resulting_status?.category !== 'closed') {
    throw new Error('The tracker did not confirm the closed status.');
  }
}

export function listRefusals(index: string): Refusal[] {
  let names: string[];
  try {
    names = readdirSync(index);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names.filter(name => /^[a-f0-9]{64}\.json$/.test(name)).sort().map(name => {
    const refusal = JSON.parse(readFileSync(join(index, name), 'utf8')) as Refusal;
    if (!refusal.item_id || !refusal.url || !refusal.summary) throw new Error(`Invalid refusal entry ${name}.`);
    return refusal;
  });
}

function recordRefusal(index: string, refusal: Refusal) {
  const key = createHash('sha256').update(`${refusal.provider}:${refusal.item_id}`).digest('hex');
  mkdirSync(index, { recursive: true });
  const file = join(index, `${key}.json`);
  const pending = join(index, `.${key}-${randomUUID()}.tmp`);
  try {
    writeFileSync(pending, `${JSON.stringify(refusal, null, 2)}\n`);
    try {
      linkSync(pending, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  } finally {
    rmSync(pending, { force: true });
  }
}

export function applyFeedback(provider: ItemProvider, index: string, input: Feedback,
  operations: Operations = { read: readItem, label: applyItemLabel, comment: publishItemComment, close: closeItem }) {
  if (input.decision !== 'accept' && input.decision !== 'reject') {
    throw new Error('Choose accept or reject.');
  }
  const item = operations.read(provider, input.reference);
  const proposed = item.labels.includes('proposal');
  if (item.closed === null) throw new Error('The current ticket status is unavailable.');
  if (input.decision === 'accept') {
    if (item.closed) throw new Error('The proposal is closed. Reopening requires an explicit request.');
    const recorded = item.comments.some(comment => comment.body.trim() === acceptance);
    if (!proposed && !recorded) throw new Error('This ticket is not a proposal.');
    if (!recorded && !operations.comment(provider, item.id, acceptance).published) {
      throw new Error('The tracker did not confirm the acceptance comment.');
    }
    if (proposed) {
      const result = operations.label(provider, { item_id: item.id, label: 'proposal', operation: 'remove' });
      if (result.status === 'failed') throw new Error(`Acceptance recorded, but label removal failed: ${result.reason}`);
    }
    return { status: 'accepted' as const, item_id: item.id, url: item.url };
  }

  if (!proposed) throw new Error('This ticket is not a proposal.');
  if (!item.closed) operations.close(item.id);
  const firstParagraph = item.description.replace(/^#{1,6}\s+[^\n]+$/gm, '').trim().split(/\n\s*\n/, 1)[0];
  const summary = firstParagraph ? `${item.title}\n\n${firstParagraph}` : item.title;
  recordRefusal(index, { provider, item_id: item.id, url: item.url, summary,
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}) });
  return { status: 'rejected' as const, item_id: item.id, url: item.url };
}

if (import.meta.main) {
  const action = process.argv[2];
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    process.chdir(root);
    const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8' }).trim();
    const index = join(gitDir, 'agent-workflows', 'explore', 'refusals');
    if (action === 'list') {
      process.stdout.write(`${JSON.stringify({ status: 'listed', refusals: listRefusals(index) })}\n`);
    } else if (action === 'feedback') {
      const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
      if (provider !== 'linear' && provider !== 'clickup') {
        throw new Error('Configure item provider as linear or clickup.');
      }
      const result = applyFeedback(provider, index, JSON.parse(readFileSync(0, 'utf8')) as Feedback);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } else {
      throw new Error('Choose list or feedback.');
    }
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage: action,
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
