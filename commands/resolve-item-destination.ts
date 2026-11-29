import { destinationCandidates as linear } from '../providers/linear/resolve-item-destination.ts';
import { destinationCandidates as clickup } from '../providers/clickup/resolve-item-destination.ts';
import { destinationNameMatcher, distance, normalizeDestinationName } from '../providers/item-destination.ts';
import type { Candidate, Run } from '../providers/item-destination.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';

type Provider = 'linear' | 'clickup';
const runCli: Run = (program, args, input) => execFileSync(program, args, {
  encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024,
});

function ambiguousDestination(provider: Provider, candidates: Candidate[]) {
  return { status: 'ambiguous' as const, provider,
    candidates: candidates.map(({ label, value, match }) => ({ label, value, match })) };
}

const adapters = { linear, clickup };

export function resolveItemDestination(provider: Provider, reference: string,
  run: Run = runCli) {
  const trimmed = reference?.trim();
  if (!trimmed) return { status: 'needs_reference' as const, provider };
  const query = normalizeDestinationName(trimmed);
  const matchName = destinationNameMatcher(query);
  const candidates = adapters[provider](trimmed, run, matchName);
  if (!candidates.length) return { status: 'not_found' as const, provider };
  const exact = candidates.filter(candidate =>
    candidate.match !== 'whole_word_name' && candidate.match !== 'possible');
  const reliable = exact.length ? exact :
    candidates.filter(candidate => candidate.match === 'whole_word_name');
  if (reliable.length === 1) {
    return { status: 'resolved' as const, provider, destination: reliable[0]!.value };
  }
  if (reliable.length) return ambiguousDestination(provider, reliable);
  if (candidates.length === 1) {
    const candidate = candidates[0]!;
    const name = normalizeDestinationName(candidate.name);
    const partialName = name.includes(query) || query.includes(name);
    if (!partialName && query.length > 5 && distance(name, query) <= 2) {
      return { status: 'resolved' as const, provider,
        destination: candidate.value,
        match: 'strong_unique_approximate' as const };
    }
  }
  return ambiguousDestination(provider, candidates);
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
    stage = 'resolve_destination';
    const input = JSON.parse(readFileSync(0, 'utf8')) as { reference?: string };
    const result = resolveItemDestination(provider, input.reference || '');
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage,
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
