import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanSandboxes, isSandboxWorktree } from './cleanup-sandbox.ts';
import { lockSandbox, ownerMarker, type SandboxContext } from './sandbox-teardown.ts';

test('tears down a completed sandbox and retains busy, active, unknown and invalid ones', t => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'cleanup-sandbox-')));
  t.after(() => rmSync(parent, { force: true, recursive: true }));
  function sandbox(item: string, marker = true) {
    const root = join(parent, 'aw-sandbox-' + item);
    mkdirSync(root);
    const context: SandboxContext = {
      version: 1, id: 'aw-11111111-1111-1111-1111-111111111111',
      root, item_id: item, repositories: [], docker: null, ports: [],
    };
    if (marker) writeFileSync(join(root, ownerMarker), JSON.stringify(context));
    return root;
  }
  const done = sandbox('completed');
  const busy = sandbox('busy');
  const active = sandbox('active');
  const unknown = sandbox('unknown');
  const unmarked = sandbox('unmarked', false);
  const invalid = sandbox('invalid');
  writeFileSync(join(invalid, ownerMarker), '{}');
  const lock = join(parent, '.sandbox-aw-sandbox-busy.lock');
  const release = lockSandbox(busy)!;
  try {
    assert.equal(existsSync(lock), true);
    const results = cleanSandboxes(id => id === 'unknown' ? undefined : ['completed', 'busy'].includes(id), parent);
    assert.ok(results.some(result => result.resource === busy && result.reason?.includes('in progress')));
    assert.ok(results.some(result => result.resource === invalid && result.reason));
    assert.equal(existsSync(done), false);
    for (const root of [active, busy, unknown, unmarked, invalid]) {
      assert.equal(existsSync(root), true);
      assert.equal(isSandboxWorktree(join(root, 'worktree'), parent), true);
    }
    assert.equal(isSandboxWorktree(join(parent, 'other'), parent), false);
  } finally {
    release();
  }
  assert.equal(existsSync(lock), false);
});
