import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { applyItemLabel } from './apply-item-label.ts';
import { publishItemComment } from './publish-item-comment.ts';
import { readItem } from './read-item.ts';
import type { ItemProvider } from './read-item.ts';
import { resolveItemProvider } from './resolve-item-provider.ts';

const acceptance = 'Product Builder proposal accepted.';
const indexHeading = '# Proposal refusals\n';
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

function readIndex(index: string): string {
  try {
    return readFileSync(index, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return indexHeading;
    throw error;
  }
}

function parseRefusal(entry: string): Refusal {
  const refusal = JSON.parse(entry) as Refusal;
  if (!refusal?.provider || !refusal.item_id || !refusal.url || !refusal.summary) {
    throw new Error('Invalid proposal refusal entry.');
  }
  return refusal;
}

function parseIndex(content: string): Refusal[] {
  return content.split(/\r?\n/).filter(line => line.startsWith('<!-- explore-refusal ')).map(line => {
    if (!line.endsWith(' -->')) throw new Error('Incomplete proposal refusal entry.');
    return parseRefusal(line.slice('<!-- explore-refusal '.length, -' -->'.length));
  });
}

export function listRefusals(index: string): Refusal[] {
  return parseIndex(readIndex(index));
}

function formatRefusal(refusal: Refusal): string {
  const text = (value: string) => value.replace(/[&<>\[\]\\]/g, character => `&#${character.charCodeAt(0)};`)
    .replace(/\s+/g, ' ');
  const url = refusal.url.replace(/[<>\s\\]/g, character => encodeURIComponent(character));
  const metadata = JSON.stringify(refusal).replaceAll('--', '\\u002d\\u002d');
  const reason = refusal.reason ? ` Reason: ${text(refusal.reason)}` : '';
  return `- [${text(refusal.item_id)}](<${url}>) — ${text(refusal.summary)}${reason}\n<!-- explore-refusal ${metadata} -->`;
}

function recordRefusals(index: string, refusals: Refusal[]) {
  const directory = dirname(index);
  mkdirSync(directory, { recursive: true });
  const lock = join(directory, '.index.lock');
  const pending = join(directory, `.index-${randomUUID()}.tmp`);
  mkdirSync(lock);
  try {
    const content = readIndex(index);
    const key = (refusal: Refusal) => `${refusal.provider}:${refusal.item_id}`;
    const known = new Set(parseIndex(content).map(key));
    const additions: string[] = [];
    for (const refusal of refusals) {
      if (known.has(key(refusal))) continue;
      additions.push(formatRefusal(refusal));
      known.add(key(refusal));
    }
    if (!additions.length) return;
    writeFileSync(pending, `${content.trimEnd()}\n\n${additions.join('\n\n')}\n`, { flag: 'wx' });
    renameSync(pending, index);
  } finally {
    rmSync(pending, { force: true });
    rmdirSync(lock);
  }
}

function importLegacyRefusals(root: string, index: string) {
  if (!existsSync(join(root, '.git'))) return;
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    { cwd: root, encoding: 'utf8' }).trim();
  const legacyIndex = join(gitDir, 'agent-workflows', 'explore', 'refusals');
  if (!existsSync(legacyIndex)) return;
  const known = new Set(listRefusals(index).map(refusal => `${refusal.provider}:${refusal.item_id}`));
  const refusals = readdirSync(legacyIndex).filter(name => /^[a-f0-9]{64}\.json$/.test(name)).sort()
    .map(name => parseRefusal(readFileSync(join(legacyIndex, name), 'utf8')))
    .filter(refusal => !known.has(`${refusal.provider}:${refusal.item_id}`));
  if (refusals.length) recordRefusals(index, refusals);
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
  recordRefusals(index, [{ provider, item_id: item.id, url: item.url, summary,
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}) }]);
  return { status: 'rejected' as const, item_id: item.id, url: item.url };
}

if (import.meta.main) {
  const action = process.argv[2];
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    process.chdir(root);
    const index = join(root, 'memory', 'explore', 'index.md');
    importLegacyRefusals(root, index);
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
