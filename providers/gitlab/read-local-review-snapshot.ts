import type { Comparison, Git } from '../../commands/read-local-review-snapshot.ts';

export function resolveDiffBase(comparison: Comparison, runGit: Git,
  ensureCommit: (sha: string) => void): string {
  if (!comparison.start_sha || !/^[0-9a-f]{40,64}$/i.test(comparison.start_sha)) {
    throw new Error('GitLab diff start SHA is unavailable.');
  }
  ensureCommit(comparison.start_sha);
  if (runGit('merge-base', comparison.start_sha, comparison.head_sha).trim() !== comparison.base_sha) {
    throw new Error('GitLab diff base does not match local history.');
  }
  return comparison.base_sha;
}
