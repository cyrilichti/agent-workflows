import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { git } from './resolve-preview.ts';
import { servePreview } from './preview-service.ts';

test('starts pinned build in isolation, verifies host URL and preserves dirty checkout', async () => {
  const root = mkdtempSync(join(tmpdir(), 'preview-fixture-'));
  try {
    git(root, 'init', '-b', 'main'); git(root, 'config', 'user.email', 'test@example.com'); git(root, 'config', 'user.name', 'Test');
    writeFileSync(join(root, 'server.cjs'), "require('http').createServer((req,res)=>res.end(process.env.PREVIEW_SHA)).listen(+process.env.PORT,'127.0.0.1')");
    git(root, 'add', '.'); git(root, 'commit', '-m', 'fixture'); const sha = git(root, 'rev-parse', 'HEAD');
    writeFileSync(join(root, 'dirty'), 'preserve');
    const result = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, 'server.cjs'] });
    assert.equal(result.status, 'running');
    if (!('cleanup' in result)) throw new Error(result.reason);
    try { assert.equal(await (await fetch(result.url)).text(), sha); assert.notEqual(result.directory, root); }
    finally { await result.cleanup(); }
    assert.equal(existsSync(join(root, 'dirty')), true); assert.equal(existsSync(result.directory), false);
    const listener = createServer(); await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
    try {
      const occupied = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, 'server.cjs'], port:(listener.address() as any).port });
      assert.equal(occupied.status, 'failed'); assert.equal((occupied as any).stage, 'reserve_port');
      assert.equal(listener.listening, true);
    } finally { listener.close(); }
    const failed = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, '-e', 'process.exit(1)'] });
    assert.equal(failed.status, 'failed');
    assert.equal(git(root, 'worktree', 'list', '--porcelain').match(/worktree /g)?.length, 1);
  } finally { rmSync(root, { recursive:true, force:true }); }
});
