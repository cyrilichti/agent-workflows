import { formatPlanComment as linear } from '../providers/linear/publish-item-plan.ts';
import { formatPlanComment as clickup } from '../providers/clickup/publish-item-plan.ts';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { publishItemComment, type Run } from './publish-item-comment.ts';
import { approvedPlanMarker } from './read-item-plan.ts';
import { resolveItemProvider } from './resolve-item-provider.ts';

type Provider = 'linear' | 'clickup';
type Input = { item_id: string; plan_path: string };
type Read = (path: string) => string;

const readPlan: Read = path => readFileSync(path, 'utf8');

const adapters = { linear, clickup };

export function formatPlanComment(provider: Provider, content: string): string {
  return adapters[provider](approvedPlanMarker, content);
}

export function publishItemPlan(provider: Provider, input: Input,
  run?: Run, read: Read = readPlan) {
  if (!input.item_id?.trim() || !input.plan_path?.trim()) {
    throw new Error('Official item ID and approved plan path are required.');
  }
  const content = read(input.plan_path);
  if (!content.trim()) throw new Error('Approved plan file is empty.');
  const comment = formatPlanComment(provider, content);

  return publishItemComment(provider, input.item_id, comment, run);
}

if (import.meta.main) {
  let stage = 'resolve_item_provider';
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    process.chdir(root);
    const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
    if (provider !== 'linear' && provider !== 'clickup') {
      throw new Error('Configure item provider as linear or clickup.');
    }
    stage = 'publish_item_plan';
    const input = JSON.parse(readFileSync(0, 'utf8')) as Input;
    process.stdout.write(`${JSON.stringify(publishItemPlan(provider, input))}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage,
      published: false, reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
