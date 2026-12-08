import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { tryLock, writeAtomic } from './conversation-files.ts';

test('writes a complete file and replaces it atomically', t => {
  const directory = mkdtempSync(join(tmpdir(), 'conversation-files-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'nested', 'message.json');
  writeAtomic(path, 'old');
  writeAtomic(path, 'new');
  assert.equal(readFileSync(path, 'utf8'), 'new');
});

test('takes over a dead owner and relocks the same queue exclusively', { timeout: 5000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'conversation-lock-'));
  const source = new URL('./conversation-files.ts', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { tryLock } from ${JSON.stringify(source)};
    if (!tryLock(process.argv[1], 'processing')) process.exit(1);
    console.log('locked');
    setInterval(() => {}, 1000);
  `, directory]);
  t.after(() => {
    child.kill('SIGKILL');
    rmSync(directory, { recursive: true, force: true });
  });
  await once(child.stdout, 'data');
  assert.equal(tryLock(directory, 'processing'), undefined);

  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  const first = tryLock(directory, 'processing');
  assert.ok(first);
  assert.equal(tryLock(directory, 'processing'), undefined);
  first();
  const second = tryLock(directory, 'processing');
  assert.ok(second);
  second();
});
