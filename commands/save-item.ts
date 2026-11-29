import { saveItem as linear } from '../providers/linear/save-item.ts';
import { saveItem as clickup } from '../providers/clickup/save-item.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';

export type Destination = string | { team: string; project?: string };
export type Input = {
  mode: 'create' | 'update';
  title: string;
  body: string;
  destination?: Destination;
  item_id?: string;
  parent_item_id?: string;
};
export type Run = (program: string, args: string[], input?: string) => string;

const runCli: Run = (program, args, input) => execFileSync(program, args, {
  encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024,
});

const adapters = { linear, clickup };

export function saveItem(provider: 'linear' | 'clickup', input: Input, run: Run = runCli) {
  if (!input.title?.trim() || typeof input.body !== 'string') {
    throw new Error('Confirmed title and Markdown body are required.');
  }
  if (input.mode !== 'create' && input.mode !== 'update') {
    throw new Error('Mode must be create or update.');
  }
  return adapters[provider](input, run);
}

if (import.meta.main) {
  let stage = 'resolve_item_provider';
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
    if (provider !== 'linear' && provider !== 'clickup') {
      throw new Error('Configure item provider as linear or clickup.');
    }
    stage = 'save_item';
    const input = JSON.parse(readFileSync(0, 'utf8')) as Input;
    const result = saveItem(provider, input);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage,
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
