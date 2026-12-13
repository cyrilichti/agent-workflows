import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publishFeedback } from './publish-feedback.ts';

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

function fixture(t: { after: (fn: () => void) => void }) {
  const temp = mkdtempSync(join(tmpdir(), 'publish-feedback-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  git(temp, 'init', '--bare', '--initial-branch=main', 'remote.git');
  git(temp, 'init', '--initial-branch=main', 'repo');
  const root = join(temp, 'repo');
  const remote = join(temp, 'remote.git');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(root, 'README.md'), 'Original\n');
  git(root, 'add', 'README.md');
  git(root, 'commit', '-m', 'Initial');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', '-u', 'origin', 'main');
  git(root, 'switch', '-c', 'active');
  writeFileSync(join(root, 'README.md'), 'Staged local edit\n');
  git(root, 'add', 'README.md');
  writeFileSync(join(root, 'README.md'), 'Unstaged local edit\n');
  return { root, remote, sandboxes: join(temp, 'sandboxes') };
}

const feedback = {
  title: 'Ambiguous [inspection] instructions',
  summary: 'The next step was unclear.',
  source: 'agent' as const,
  workflow: '/inspect',
  context: 'The delivery had already been published.',
  problem: 'The order of two instructions was unclear.',
};

test('publishes the Markdown entry and index without changing the active checkout', t => {
  const { root, remote, sandboxes } = fixture(t);
  const localStatus = git(root, 'status', '--porcelain');
  const localHead = git(root, 'rev-parse', 'HEAD');
  const result = publishFeedback(root, feedback, sandboxes, input => {
    assert.equal(input.target_branch, 'main');
    const changed = git(remote, 'diff', '--name-only', 'main', input.source_branch);
    assert.deepEqual(changed.split('\n').sort(), [
      `memory/feedback/${input.source_branch.split('/')[1]}.md`,
      'memory/feedback/index.md',
    ]);
    const entry = git(remote, 'show', `${input.source_branch}:${changed.split('\n')[0]}`);
    assert.match(entry, /Source: agent\n- Workflow: \/inspect/);
    assert.match(entry, /## Context\n\nThe delivery/);
    assert.match(entry, /## Problem\n\nThe order/);
    const index = git(remote, 'show', `${input.source_branch}:memory/feedback/index.md`);
    assert.ok(index.includes('Ambiguous \\[inspection\\] instructions'));
    assert.ok(index.includes('— The next step was unclear.'));
    assert.match(git(root, 'worktree', 'list'), /aw-feedback-/);
    return { url: 'https://example.com/pull/42', request_id: 42 };
  });
  assert.equal(result.status, 'published', JSON.stringify(result));
  assert.equal(git(root, 'branch', '--show-current'), 'active');
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead);
  assert.equal(git(root, 'status', '--porcelain'), localStatus);
  assert.doesNotMatch(git(root, 'worktree', 'list'), /aw-feedback-/);
});

test('keeps the worktree and branch available when request creation fails', t => {
  const { root, remote, sandboxes } = fixture(t);
  const result = publishFeedback(root, feedback, sandboxes, () => {
    throw new Error('Provider unavailable');
  });
  assert.equal(result.status, 'failed');
  if (result.status !== 'failed') return;
  assert.equal(result.stage, 'create_request');
  assert.equal(result.reason, 'Provider unavailable');
  assert.ok(result.worktree && existsSync(result.worktree));
  assert.ok(result.source_branch && git(remote, 'rev-parse', result.source_branch));
  assert.match(git(root, 'worktree', 'list'), /aw-feedback-/);
});
