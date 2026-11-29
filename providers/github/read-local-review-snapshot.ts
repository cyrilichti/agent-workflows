import type { Comparison, Git } from '../../commands/read-local-review-snapshot.ts';

export function resolveDiffBase(comparison: Comparison, runGit: Git): string {
  const bases = runGit('merge-base', '--all', comparison.base_sha, comparison.head_sha).trim().split('\n');
  if (bases.length !== 1 || !/^[0-9a-f]{40,64}$/i.test(bases[0]!)) {
    throw new Error('GitHub request has no unique merge base.');
  }
  return bases[0]!;
}
