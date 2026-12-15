import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { applyItemLabel } from './apply-item-label.ts';
import { resolveItemProvider } from './resolve-item-provider.ts';
import { saveItem } from './save-item.ts';
import type { Destination } from './save-item.ts';
import type { ItemProvider } from './read-item.ts';

type Proposal = { title: string; body: string };
type Input = { destination: Destination; proposals: Proposal[]; min_tickets?: number; max_tickets?: number };
type Operations = { save: typeof saveItem; label: typeof applyItemLabel };

export function saveProposals(provider: ItemProvider, input: Input,
  operations: Operations = { save: saveItem, label: applyItemLabel }) {
  const { destination, proposals, min_tickets: min, max_tickets: max } = input;
  for (const [name, value] of [['min_tickets', min], ['max_tickets', max]] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`${name} must be a nonnegative integer.`);
    }
  }
  if (min !== undefined && max !== undefined && min > max) {
    throw new Error('min_tickets must not exceed max_tickets.');
  }
  if (!Array.isArray(proposals) || proposals.some(proposal =>
    typeof proposal?.title !== 'string' || !proposal.title.trim() ||
    typeof proposal.body !== 'string' || !proposal.body.trim())) {
    throw new Error('Supply proposals with a title and body.');
  }

  const created: Array<ReturnType<typeof saveItem>> = [];
  let pending: ReturnType<typeof saveItem> | undefined;
  let remainingLabels: string[] = [];
  for (const proposal of proposals.slice(0, max)) {
    try {
      pending = operations.save(provider, { mode: 'create', destination,
        title: proposal.title, body: proposal.body });
      remainingLabels = ['proposal', 'agent-shaped'];
      while (remainingLabels.length) {
        const label = operations.label(provider, { item_id: pending.item_reference, label: remainingLabels[0]! });
        if (label.status === 'failed') throw new Error(label.reason);
        remainingLabels.shift();
      }
      created.push(pending);
      pending = undefined;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { status: 'failed' as const, stage: pending ? 'label_proposal' : 'create_proposal',
        reason, created, pending, remaining_labels: remainingLabels, title: proposal.title };
    }
  }
  return { status: 'saved' as const, created, shortfall: Math.max(0, (min ?? 0) - created.length) };
}

if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    process.chdir(root);
    const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
    if (provider !== 'linear' && provider !== 'clickup') {
      throw new Error('Configure item provider as linear or clickup.');
    }
    const input = JSON.parse(readFileSync(0, 'utf8')) as Input;
    const result = saveProposals(provider, input);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.status === 'failed') process.exitCode = 1;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage: 'prepare_proposals',
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
