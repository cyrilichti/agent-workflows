import { basename } from 'node:path';
import { configuredPaths, inspectConfigured, inspectParents } from './resolve-local-project-directory.ts';

type Match = { name: string; path: string } | { name: string; status: 'not found' | 'ambiguous' };

function normalize(value: string): string {
  let name = value.trim();
  try { name = new URL(name).pathname; }
  catch { /* A repository name or owner/name is also valid. */ }
  return basename(name.replace(/\/$/, '').replace(/\.git$/, ''))
    .toLowerCase().replace(/[\s._-]+/g, '-').replace(/^-+|-+$/g, '');
}

function match(name: string, configured: string[], neighbors: string[]): Match {
  const normalized = normalize(name);
  const exact = (paths: string[]) => [...new Set(paths)].filter(path => normalize(basename(path)) === normalized);
  const paths = exact(configured);
  const candidates = paths.length ? paths : exact(neighbors);
  if (!candidates.length) return { name, status: 'not found' };
  if (candidates.length > 1) return { name, status: 'ambiguous' };
  return { name, path: candidates[0]! };
}

function resolve(names: unknown): { results: Match[] } | { status: 'search incomplete' } {
  if (!Array.isArray(names) || !names.length || names.some(name => typeof name !== 'string' || !name.trim() || !normalize(name))) {
    throw new Error('Expected a nonempty JSON array of repository names.');
  }
  const paths = configuredPaths();
  const configured = inspectConfigured(paths);
  const neighbors = inspectParents(paths);
  if (configured.incomplete || neighbors.incomplete) return { status: 'search incomplete' };
  return { results: [...new Set(names as string[])].map(name => match(name, configured.repositories, neighbors.repositories)) };
}

try {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--repository-names') {
    throw new Error('Pass --repository-names with one JSON array of repository names.');
  }
  process.stdout.write(`${JSON.stringify(resolve(JSON.parse(args[1]!)))}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
