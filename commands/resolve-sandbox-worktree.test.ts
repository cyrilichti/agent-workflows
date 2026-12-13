import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { recordOwnership } from './sandbox-create.ts';
import { resolveSandboxWorktree } from './resolve-sandbox-worktree.ts';
import type { SandboxContext } from './sandbox-teardown.ts';

const completed = (value: unknown) => JSON.stringify({ status: 'completed', text: JSON.stringify(value) });

test('resolves only the selected sandbox project and preserves its context', (t) => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'resolve-sandbox-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = join(directory, 'aw-sandbox-example');
  const source = join(directory, 'project');
  const worktree = join(root, 'project');
  mkdirSync(source);
  mkdirSync(worktree, { recursive: true });
  const sandbox_context: SandboxContext = {
    version: 1, id: 'aw-00000000-0000-0000-0000-000000000001', item_id: 'ticket',
    root, repositories: [{ source, worktree }], docker: null, ports: [],
  };
  recordOwnership(sandbox_context);
  const response = completed({ status: 'prepared', sandbox_context });
  assert.deepEqual(resolveSandboxWorktree(response, 'ticket', source), {
    status: 'resolved', directory: worktree, sandbox_context_json: JSON.stringify(sandbox_context),
  });
  assert.equal(resolveSandboxWorktree(response, 'different', source).status, 'failed');
  assert.equal(resolveSandboxWorktree(response, 'ticket', directory).status, 'failed');
  rmSync(worktree, { recursive: true });
  symlinkSync(source, worktree);
  assert.equal(resolveSandboxWorktree(response, 'ticket', source).status, 'failed');
});

test('preserves reported preparation failures and rejects malformed results', () => {
  const failure = { status: 'failed', stage: 'docker', reason: 'docker failed' };
  assert.deepEqual(resolveSandboxWorktree(completed(failure), 'ticket', '/project'), failure);
  assert.equal(resolveSandboxWorktree('not JSON', 'ticket', '/project').stage, 'validate');
  assert.equal(resolveSandboxWorktree('{}', 'ticket', '/project').stage, 'inference');
});
