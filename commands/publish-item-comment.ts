import { publishItemComment as linear } from '../providers/linear/publish-item-comment.ts';
import { publishItemComment as clickup } from '../providers/clickup/publish-item-comment.ts';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';

export type ItemProvider = 'linear' | 'clickup';
export type Run = (program: string, args: string[], input?: string) => string;
const runCli: Run = (program, args, input) => execFileSync(program, args, {
  encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024,
});

function parseJson(output: string): unknown {
  const start = output.search(/^[\[{]/m);
  if (start < 0) throw new Error('Comment mutation returned no JSON result.');
  return JSON.parse(output.slice(start));
}

const adapters = { linear, clickup };

export function publishItemComment(provider: ItemProvider, itemId: string, comment: string, run: Run = runCli) {
  return adapters[provider](itemId, comment, run, parseJson);
}

if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    process.chdir(root);
    const [itemId, comment] = process.argv.slice(2);
    if (!itemId?.trim()) {
      process.stdout.write(`${JSON.stringify({ status: 'skipped', reason: 'no_selected_item' })}\n`);
    } else {
      if (!comment?.trim()) throw new Error('A nonblank comment is required.');
      const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
      if (provider !== 'linear' && provider !== 'clickup') {
        throw new Error('Configure item provider as linear or clickup.');
      }
      process.stdout.write(`${JSON.stringify(publishItemComment(provider, itemId, comment))}\n`);
    }
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', published: false,
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
