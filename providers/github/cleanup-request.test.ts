import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { matchDelivery, readDelivery } from './cleanup-request.ts';

test('reads a merged delivery and binds it to the source repository', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'gh');
    assert.equal(args.at(-1), 'repos/acme/repo/pulls/7');
    return JSON.stringify({
      number: 7, merged: true,
      head: { sha: 'head', ref: 'topic', repo: { id: 12, full_name: 'acme/repo', default_branch: 'main' } },
      base: { ref: 'main', repo: { id: 12, full_name: 'acme/repo', default_branch: 'main' } },
    });
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  const url = new URL('https://github.example/acme/repo/pull/7');
  assert.deepEqual(matchDelivery(url.pathname)?.slice(1), ['acme/repo', '7']);
  assert.deepEqual(readDelivery(url, 'acme/repo', '7'), {
    provider: 'github', host: 'github.example', repository: 'acme/repo', repositoryId: 12, request: url.href, state: 'merged',
    branch: 'topic', target: 'main', defaultBranch: 'main', sha: 'head',
  });
});
