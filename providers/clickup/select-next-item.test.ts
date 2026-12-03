import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fetchCandidates } from './select-next-item.ts';

test('ClickUp adapter requests planned tasks and normalizes statuses, labels, and dates', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'clickup-adapter-'));
  const previousPath = process.env.PATH;
  const previousFixture = process.env.CLICKUP_TEST_FIXTURE;
  const previousArgs = process.env.CLICKUP_TEST_ARGS;
  t.after(() => {
    process.env.PATH = previousPath;
    if (previousFixture === undefined) delete process.env.CLICKUP_TEST_FIXTURE;
    else process.env.CLICKUP_TEST_FIXTURE = previousFixture;
    if (previousArgs === undefined) delete process.env.CLICKUP_TEST_ARGS;
    else process.env.CLICKUP_TEST_ARGS = previousArgs;
    rmSync(directory, { recursive: true, force: true });
  });
  const fixture = join(directory, 'tasks.json');
  const args = join(directory, 'args.txt');
  writeFileSync(join(directory, 'clickup-cli'), `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.CLICKUP_TEST_ARGS, JSON.stringify(args) + '\\n');
const payload = JSON.parse(readFileSync(process.env.CLICKUP_TEST_FIXTURE, 'utf8'));
process.stdout.write(JSON.stringify(args[1] === 'get' ? [payload.blockers[args[2]]] : payload.tasks));
`, { mode: 0o755 });
  writeFileSync(fixture, JSON.stringify({
    tasks: [
      { name: 'First', id: '1', url: 'https://example.test/1', list: { name: 'Queue' },
        status: { status: ' To Do ' }, tags: [{ name: 'agent-planned' }], date_updated: '123',
        dependencies: [{ task_id: '1', depends_on: 'done' }, { task_id: 'outgoing', depends_on: '1' }] },
      { name: 'Second', id: '2', url: 'https://example.test/2', list: null,
        status: { status: 'unknown' }, tags: [], date_updated: 'invalid',
        dependencies: [{ task_id: '2', depends_on: 'done' }, { task_id: '2', depends_on: 'canceled' }] },
    ],
    blockers: {
      done: { id: 'done', status: { type: 'done', status: 'Réalisé' } },
      canceled: { id: 'canceled', status: { type: 'closed', status: 'Cancelled' } },
    },
  }));
  process.env.PATH = `${directory}:${previousPath ?? ''}`;
  process.env.CLICKUP_TEST_FIXTURE = fixture;
  process.env.CLICKUP_TEST_ARGS = args;

  assert.deepEqual(fetchCandidates(), [
    { name: 'First', id: '1', url: 'https://example.test/1', list: 'Queue',
      category: 'waiting', blocked: false, labels: ['agent-planned'], updatedAt: 123 },
    { name: 'Second', id: '2', url: 'https://example.test/2', list: null,
      category: null, blocked: true, labels: [], updatedAt: NaN },
  ]);
  assert.deepEqual(readFileSync(args, 'utf8').trim().split('\n').map(line => JSON.parse(line)), [
    ['task', 'search', '--tag', 'agent-planned', '--subtasks', '--page', '0', '--output', 'json'],
    ['task', 'get', 'done', '--output', 'json'],
    ['task', 'get', 'canceled', '--output', 'json'],
  ]);
});
