import assert from 'node:assert/strict';
import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { listItemTitles, searchItems } from './search-items.ts';

test('dispatches title search to the specified provider', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string) => {
    if (program === 'linear') return '{"data":{"issues":{"nodes":[{"id":"issue","title":"Atlas"}]}}}';
    assert.equal(program, 'clickup-cli');
    return '[{"id":"task","name":"Atlas"}]';
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.equal(searchItems('linear', 'Atlas')[0]?.provider_id, 'issue');
  assert.equal(searchItems('clickup', 'Atlas')[0]?.provider_id, 'task');
  assert.deepEqual(cli.mock.calls.map(call => call.arguments[0]), ['linear', 'clickup-cli']);
});

test('lists all titles in the resolved project or list, including closed items', t => {
  const cli = t.mock.method(childProcess, 'execFileSync', (program: string, args: string[],
    options: { input?: string }) => {
    if (program === 'clickup-cli') {
      assert.deepEqual(args, ['task', 'list', '--list', 'list-1', '--all', '--include-closed',
        '--subtasks', '--output', 'json']);
      return JSON.stringify([{ id: 'task', name: 'Report', url: 'https://app.clickup.com/t/task',
        status: { type: 'closed' } }]);
    }
    const variables = JSON.parse(args[2]!);
    assert.equal(variables.id, 'project-1');
    assert.match(options.input!, /project: \{id:/);
    const lastPage = variables.after === 'next';
    if (!lastPage) assert.equal(variables.after, null);
    return JSON.stringify({ data: { issues: {
      nodes: [{ identifier: lastPage ? 'ISS-2' : 'ISS-1', title: 'Report', url: 'https://linear.app/issue',
        state: { type: lastPage ? 'canceled' : 'backlog' } }],
      pageInfo: { hasNextPage: !lastPage, endCursor: lastPage ? null : 'next' },
    } } });
  });
  syncBuiltinESMExports();
  t.after(() => {
    cli.mock.restore();
    syncBuiltinESMExports();
  });

  assert.deepEqual(listItemTitles('linear', { team: 'team-1', project: 'project-1' })
    .map(item => [item.item_id, item.closed]), [['ISS-1', false], ['ISS-2', true]]);
  assert.equal(listItemTitles('clickup', 'list-1')[0]?.closed, true);
  assert.throws(() => listItemTitles('clickup', { team: 'team-1' }), /resolved destination/);
});
