import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanupWindow, deliveryLinks } from './cleanup-remote.ts';

const from = '2026-01-15T10:00:00Z';
const until = '2026-01-15T11:00:00Z';

test('clamps the first interval and rejects broad or unordered replays', () => {
  const activation = '2026-01-15T10:30:00Z';
  assert.deepEqual(cleanupWindow(from, until, activation), {
    start: Date.parse(activation), end: Date.parse(until),
  });
  assert.equal(cleanupWindow(from, until, '2026-01-15T11:10:00Z').start, Date.parse(until));
  assert.throws(() => cleanupWindow(until, from, activation));
  assert.throws(() => cleanupWindow('2026-01-15T09:00:00Z', until, activation));
});

test('selects completed items across pages with exclusive upper bounds for both providers', t => {
  const bin = mkdtempSync(join(tmpdir(), 'cleanup-window-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'linear'), `#!/usr/bin/env node
    const args = process.argv;
    const { after } = JSON.parse(args[args.indexOf('--variables-json') + 1]);
    const entry = (id, completedAt, type = 'completed') => ({ id, completedAt, state: { type } });
    const nodes = after ? [entry('second', '2026-01-15T10:13:00Z'), entry('upper', '${until}')]
      : [entry('first', '${from}'), entry('reopened', '${from}', 'started')];
    console.log(JSON.stringify({data: {issues: {nodes, pageInfo: {hasNextPage: !after, endCursor: after ? null : 'next'}}}}));
  `, { mode: 0o755 });
  writeFileSync(join(bin, 'clickup-cli'), `#!/usr/bin/env node
    const args = process.argv;
    const page = args[args.indexOf('--page') + 1];
    const entry = (id, when, type = 'done') => ({ id, date_done: String(Date.parse(when)), status: { type } });
    const tasks = page === '0'
      ? [entry('first', '${from}'), ...Array.from({length: 99}, (_, i) => entry('pending' + i, '${from}', 'custom'))]
      : [entry('second', '2026-01-15T10:13:00Z'), entry('upper', '${until}')];
    console.log(JSON.stringify(tasks));
  `, { mode: 0o755 });
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { cleanupWindow, completedItems } from './commands/cleanup-remote.ts';
    const window = cleanupWindow('${from}', '${until}', '${from}');
    console.log(JSON.stringify(['linear', 'clickup'].map(provider => completedItems(provider, window))));
  `], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.deepEqual(JSON.parse(output), [['first', 'second'], ['first', 'second']]);
});

test('deduplicates request URLs from result comments across repositories and hosts', () => {
  const primary = 'https://github.com/acme/one/pull/42';
  assert.deepEqual(deliveryLinks({
    request_backlinks: [primary],
    comments: [
      { id: 'plain', body: 'See https://github.com/acme/unrelated/pull/43' },
      { id: 'result', body: '## Résultat\n' +
        '[Main](https://github.com/ACME/One/pull/42#discussion) ' +
        '[Other](https://gitlab.com/group/two/-/merge_requests/8) ' +
        'https://gitlab.com/group/two/-/merge_requests/8.' },
    ],
  }), [primary, 'https://gitlab.com/group/two/-/merge_requests/8']);
});
