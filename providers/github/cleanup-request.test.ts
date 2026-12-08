import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { matchDelivery, readDelivery, requestsForBranch } from './cleanup-request.ts';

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
    branch: 'topic', defaultBranch: 'main',
  });
});

test('checks open and closed requests on the exact source ref across pages', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'gh');
    assert.ok(args.includes('graphql'));
    assert.ok(args.includes('ref=refs/heads/topic/one'));
    const next = args.includes('after=next');
    return JSON.stringify({ data: { repository: { nameWithOwner: 'acme/fork',
      ref: { associatedPullRequests: { nodes: [{ state: next ? 'OPEN' : 'CLOSED' }],
        pageInfo: { hasNextPage: !next, endCursor: next ? null : 'next' } } } } } });
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });
  assert.deepEqual(requestsForBranch({ provider: 'github', host: 'github.com', repository: 'acme/fork' }, 'topic/one'),
    ['closed', 'open']);
});
