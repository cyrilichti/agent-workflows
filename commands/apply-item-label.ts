import { applyItemLabel as linear } from '../providers/linear/apply-item-label.ts';
import { applyItemLabel as clickup } from '../providers/clickup/apply-item-label.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';

export type Input = { item_id: string; label: string; operation?: 'add' | 'remove' };
export type Run = (program: string, args: string[], input?: string) => string;

const runCli: Run = (program, args, input) => execFileSync(program, args, {
  encoding: 'utf8', input,
});

const adapters = { linear, clickup };

export function applyItemLabel(provider: 'linear' | 'clickup', input: Input,
  run: Run = runCli) {
  if (!input.item_id?.trim() || !input.label?.trim()) {
    throw new Error('Item ID and label are required.');
  }
  if (input.operation !== undefined && input.operation !== 'add' && input.operation !== 'remove') {
    throw new Error('Label operation must be add or remove.');
  }
  return adapters[provider](input, run);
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
    const result = applyItemLabel(provider, input);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.applied) process.exitCode = 1;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage: 'apply_label',
      applied: false, reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
