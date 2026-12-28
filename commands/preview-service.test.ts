import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { git } from './resolve-preview.ts';
import { recordOwnership, run } from './sandbox-teardown.ts';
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
    try { assert.equal(await (await fetch(result.url)).text(), sha); assert.notEqual(result.directory, root); }
    finally { await result.cleanup(); }
    assert.equal(existsSync(join(root, 'dirty')), true); assert.equal(existsSync(result.directory), false);
    const listener = createServer(); await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
    try {
      const occupied = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, 'server.cjs'], port:(listener.address() as any).port });
      assert.equal(occupied.status, 'failed'); assert.equal((occupied as any).stage, 'reserve_port');
      assert.equal(listener.listening, true);
    } finally { listener.close(); }
    const sandboxRoot = realpathSync(mkdtempSync(join(tmpdir(), 'aw-sandbox-')));
    const sandboxTree = join(sandboxRoot, 'repo');
    git(root, 'worktree', 'add', '--detach', sandboxTree, sha);
    const context = { version:1 as const, id:'aw-12345678-1234-1234-1234-123456789abc', item_id:'fixture', root:sandboxRoot, repositories:[{source:root, worktree:sandboxTree}], docker:null, ports:[] };
    recordOwnership(context);
    try {
      const sandbox = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, 'server.cjs'], sandbox_context:context });
      assert.equal(sandbox.status, 'running');
      try { assert.equal(sandbox.environment, 'sandbox-isolated'); assert.equal(await (await fetch(sandbox.url)).text(), sha); }
      finally { await sandbox.cleanup(); }
      assert.equal(existsSync(sandboxTree), true);
    } finally { git(root, 'worktree', 'remove', '--force', sandboxTree); rmSync(sandboxRoot, {recursive:true, force:true}); }
    const failed = await servePreview(root, { item_id:'fixture', sha, command:[process.execPath, '-e', 'process.exit(1)'] });
    assert.equal(failed.status, 'failed');
    assert.equal(git(root, 'worktree', 'list', '--porcelain').match(/worktree /g)?.length, 1);
  } finally { rmSync(root, { recursive:true, force:true }); }
});

test('Docker sandbox preview uses its host binding and restores the original port inventory', {skip:!process.env.SANDBOX_PREVIEW_CONTEXT}, async () => {
  const {sandbox_context} = JSON.parse(readFileSync(process.env.SANDBOX_PREVIEW_CONTEXT!, 'utf8'));
  const root = process.cwd();
  const ports = () => JSON.parse(run('sbx', ['ports', sandbox_context.docker.name, '--format', 'json', '--no-input']).stdout);
  const before = ports();
  const result = await servePreview(root, {item_id:sandbox_context.item_id, sha:git(root,'rev-parse','HEAD'), sandbox_context,
    command:['python3','-u','-c', `import os,http.server
class H(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  self.send_response(200); self.end_headers(); self.wfile.write(os.environ['PREVIEW_SHA'].encode())
http.server.HTTPServer(('0.0.0.0',int(os.environ['PORT'])),H).serve_forever()`]});
  assert.equal(result.status, 'running');
  try { assert.equal(await (await fetch(result.url)).text(), result.sha); assert.equal(ports().length, before.length+1); }
  finally { await result.cleanup(); }
  assert.deepEqual(ports(), before);
});
