import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { matchDelivery, readDelivery, requestsForBranch } from './cleanup-request.ts';

test('reads a merged delivery and binds it to the source repository', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'glab');
    if (args.at(-1) === 'projects/12') {
      return '{"id":12,"path_with_namespace":"acme/group/repo","default_branch":"main"}';
    }
    assert.equal(args.at(-1), 'projects/acme%2Fgroup%2Frepo/merge_requests/7');
    return '{"iid":7,"state":"merged","source_project_id":12,"target_project_id":12,"source_branch":"topic","target_branch":"main","sha":"head"}';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  const url = new URL('https://gitlab.example/acme/group/repo/-/merge_requests/7');
  assert.deepEqual(matchDelivery(url.pathname)?.slice(1), ['acme/group/repo', '7']);
  assert.deepEqual(readDelivery(url, 'acme/group/repo', '7'), {
    provider: 'gitlab', host: 'gitlab.example', repository: 'acme/group/repo', repositoryId: 12, request: url.href, state: 'merged',
    branch: 'topic', defaultBranch: 'main',
  });
});

test('matches only requests sourced from the verified project', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[]) => {
    assert.equal(program, 'glab');
    assert.match(args.at(-1)!, /merge_requests\?scope=all&source_branch=topic%2Fone/);
    return JSON.stringify([
      { state: 'closed', source_project_id: 12, target_project_id: 7, source_branch: 'topic/one' },
      { state: 'opened', source_project_id: 11, target_project_id: 7, source_branch: 'topic/one' },
    ]);
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });
  assert.deepEqual(requestsForBranch({ provider: 'gitlab', host: 'gitlab.com',
    repository: 'acme/fork', repositoryId: 12 }, 'topic/one'), ['closed']);
});
