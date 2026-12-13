import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const cli = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.TEST_DONE_ROOT;
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const statePath = path.join(root, 'state.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const save = () => fs.writeFileSync(statePath, JSON.stringify(state));
const output = value => process.stdout.write(JSON.stringify(value) + '\\n');
if (name === 'linear') {
  if (args.includes('api')) {
    output({ data: { issue: { id: 'uuid-1', identifier: 'ICY-1',
      state: { id: state.done ? 'done' : 'review', name: state.done ? 'Done' : 'Review',
        type: state.done ? 'completed' : 'started' },
      team: { id: 'team-1', key: 'ICY' }, project: null } } });
  } else if (args[0] === 'issue' && args[1] === 'view') {
    output({ title: 'A task', description: '', url: 'https://linear.app/acme/issue/ICY-1',
      labels: state.label ? [{ name: 'agent-inspected' }] : [],
      comments: (state.links ?? [state.versionProvider === 'gitlab'
        ? 'https://gitlab.example/acme/repo/-/merge_requests/7'
        : 'https://github.com/acme/repo/pull/7']).map((url, index) => ({
        id: 'comment-' + index, body: 'Draft ' + (state.versionProvider === 'gitlab' ? 'MR' : 'PR')
          + ': ' + url,
      })) });
  } else if (args[0] === 'team' && args[1] === 'states') {
    const statuses = [
      { id: 'review', name: 'Review', type: 'started' },
      { id: 'done', name: 'Done', type: 'completed' },
    ];
    if (state.ambiguous) statuses.push({ id: 'also-done', name: 'Finished', type: 'completed' });
    output(statuses);
  } else if (args[0] === 'issue' && args[1] === 'update') {
    state.itemUpdates++;
    if (state.failItem) { save(); process.exit(2); }
    state.done = true;
    save();
  } else process.exit(3);
} else if (name === 'clickup-cli') {
  const doneStatus = { id: 'done', status: 'réalisé', type: 'done' };
  const closedStatus = { id: 'closed', status: 'complete', type: 'closed' };
  const reviewStatus = { id: 'review', status: 'en validation', type: 'custom' };
  if (args[0] === 'task' && args[1] === 'get') {
    output([{ id: 'task-1', name: 'A task', description: '',
      url: 'https://app.clickup.com/t/task-1',
      status: state.done ? doneStatus : reviewStatus,
      list: { id: 'list-1' }, tags: state.label ? [{ name: 'agent-inspected' }] : [] }]);
  } else if (args[0] === 'comment' && args[1] === 'list') {
    output([{ id: 'comment-1', date: '1', comment: [{ text:
      'Draft MR: https://gitlab.example/acme/repo/-/merge_requests/7' }] }]);
  } else if (args[0] === 'list' && args[1] === 'get') {
    const statuses = [reviewStatus, closedStatus];
    if (!state.noDone) statuses.push(doneStatus);
    if (state.ambiguous) statuses.push({ id: 'also-done', status: 'livré', type: 'done' });
    output([{ statuses }]);
  } else if (args[0] === 'task' && args[1] === 'update') {
    state.itemUpdates++;
    state.itemTarget = args[args.indexOf('--status') + 1];
    state.done = state.itemTarget === doneStatus.status;
    save();
    output([{ status: state.done ? doneStatus : closedStatus }]);
  } else process.exit(3);
} else if (name === 'gh') {
  if (args[0] !== 'api') process.exit(3);
  if (args.includes('PUT')) {
    state.mergeCalls++;
    state.merged = true;
    state.mergeInput = fs.readFileSync(0, 'utf8');
    save();
    output({ merged: true });
  } else {
    state.readCalls++;
    const sha = state.stale && state.readCalls > 1 ? 'changed' : 'head-1';
    save();
      output({ number: 7, title: 'A task', state: state.merged ? 'closed' : 'open',
      merged: state.merged, draft: false, mergeable: !state.blocked, head: { ref: 'feature', sha },
      base: { ref: 'main' }, body: '', html_url: 'https://github.com/acme/repo/pull/7',
      mergeable_state: state.conflict ? 'dirty' : undefined });
  }
} else if (name === 'glab') {
  if (args[0] === 'mr' && args[1] === 'merge') {
    state.mergeCalls++;
    state.mergeArgs = args;
    state.merged = true;
    save();
  } else if (args[0] === 'api') {
    state.readCalls++;
    const sha = state.stale && state.readCalls > 1 ? 'changed' : 'head-1';
    save();
    output({ iid: 7, title: 'A task', state: state.merged ? 'merged' : 'opened',
      draft: false, source_branch: 'feature', sha, target_branch: 'main',
      description: '', web_url: 'https://gitlab.example/acme/repo/-/merge_requests/7',
      detailed_merge_status: state.conflict ? 'conflict' : state.blocked ? 'not_approved' : 'mergeable' });
  } else process.exit(3);
} else process.exit(3);
`;

function fixture(overrides: Record<string, unknown> = {}, versionProvider: 'github' | 'gitlab' =
  'github', itemProvider: 'linear' | 'clickup' = 'linear') {
  const root = mkdtempSync(join(tmpdir(), 'done-command-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(root, 'agent-workflows.yaml'),
    `item:\n  provider: ${itemProvider}\nversion:\n  provider: ${versionProvider}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', versionProvider === 'github'
    ? 'https://github.com/acme/repo.git' : 'https://gitlab.example/acme/repo.git']);
  const initial = { label: true, merged: false, done: false, ambiguous: false, blocked: false,
    stale: false, failItem: false, mergeCalls: 0, itemUpdates: 0, readCalls: 0,
    versionProvider,
    ...overrides };
  writeFileSync(join(root, 'state.json'), JSON.stringify(initial));
  for (const name of ['linear', 'clickup-cli', 'gh', 'glab'])
    writeFileSync(join(bin, name), cli, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TEST_DONE_ROOT: root };
  return {
    run(input: unknown = { reference: 'ICY-1' }) {
      const code = `import { readFileSync } from 'node:fs';
import { completeDone } from '${resolve('commands/done.ts')}';
const input = JSON.parse(readFileSync(0, 'utf8'));
const result = completeDone(process.argv[1], input.reference, input.query);
process.stdout.write(JSON.stringify(result));
process.exitCode = result.status === 'complete' ? 0 : 1;`;
      const proc = spawnSync(process.execPath, ['--input-type=module', '-e', code, root], {
        cwd: root, env, input: JSON.stringify(input), encoding: 'utf8',
      });
      return { code: proc.status, value: JSON.parse(proc.stdout), stderr: proc.stderr };
    },
    state() { return JSON.parse(readFileSync(join(root, 'state.json'), 'utf8')); },
    cleanup() { rmSync(root, { recursive: true, force: true }); },
  };
}

test('done squash merges an unchanged request and completes its item', () => {
  const f = fixture();
  try {
    const result = f.run();
    assert.equal(result.code, 0, JSON.stringify(result));
    assert.equal(result.value.status, 'complete');
    assert.equal(result.value.request.state, 'merged');
    assert.equal(result.value.item.status, 'Done');
    assert.equal(f.state().mergeCalls, 1);
    assert.equal(f.state().itemUpdates, 1);
    assert.deepEqual(JSON.parse(f.state().mergeInput),
      { sha: 'head-1', merge_method: 'squash' });
  } finally { f.cleanup(); }
});

test('done uses GitLab squash merge with the frozen head SHA', () => {
  const f = fixture({}, 'gitlab');
  try {
    const result = f.run();
    assert.equal(result.value.status, 'complete', JSON.stringify(result));
    assert.deepEqual(f.state().mergeArgs, ['mr', 'merge', '7', '--repo',
      'https://gitlab.example/acme/repo', '--squash', '--sha', 'head-1',
      '--auto-merge=false', '--yes']);
  } finally { f.cleanup(); }
});

test('done targets ClickUp done while closed also exists', () => {
  const f = fixture({}, 'gitlab', 'clickup');
  try {
    const result = f.run({ reference: 'task-1' });
    assert.equal(result.value.status, 'complete', JSON.stringify(result));
    assert.equal(result.value.item.status, 'réalisé');
    assert.equal(f.state().itemTarget, 'réalisé');
  } finally { f.cleanup(); }
});

test('done stops before mutation when ClickUp done is missing or ambiguous', () => {
  for (const scenario of [{ noDone: true }, { ambiguous: true }]) {
    const f = fixture(scenario, 'gitlab', 'clickup');
    try {
      const result = f.run({ reference: 'task-1' });
      assert.equal(result.value.status, 'stopped', JSON.stringify(result));
      assert.equal(result.value.stage, 'resolve_item_status');
      assert.equal(f.state().mergeCalls, 0);
      assert.equal(f.state().itemUpdates, 0);
    } finally { f.cleanup(); }
  }
});

test('done skips merge for an already merged request', () => {
  const f = fixture({ merged: true });
  try {
    const result = f.run();
    assert.equal(result.value.status, 'complete', JSON.stringify(result));
    assert.equal(f.state().mergeCalls, 0);
    assert.equal(f.state().itemUpdates, 1);
  } finally { f.cleanup(); }
});

test('done hands confirmed GitHub and GitLab conflicts back with the exact request', () => {
  for (const provider of ['github', 'gitlab'] as const) {
    const f = fixture({ conflict: true, blocked: true }, provider);
    try {
      const { value } = f.run();
      assert.equal(value.status, 'conflict', JSON.stringify(value));
      assert.equal(value.recovery.request_id, 7);
      assert.equal(value.recovery.head_sha, 'head-1');
      assert.equal(value.recovery.source_branch, 'feature');
      assert.equal(value.recovery.target_branch, 'main');
      assert.equal(f.state().mergeCalls, 0);
      assert.equal(f.state().itemUpdates, 0);
    } finally { f.cleanup(); }
  }
});

test('done reports a GitLab approval blocker without entering conflict recovery', () => {
  const f = fixture({ blocked: true }, 'gitlab');
  try {
    const { value } = f.run();
    assert.equal(value.status, 'stopped');
    assert.match(value.reason, /not_approved/);
  } finally { f.cleanup(); }
});

test('done performs no mutation when request and item are already complete', () => {
  const f = fixture({ merged: true, done: true });
  try {
    const result = f.run();
    assert.equal(result.value.status, 'complete', JSON.stringify(result));
    assert.equal(f.state().mergeCalls, 0);
    assert.equal(f.state().itemUpdates, 0);
  } finally { f.cleanup(); }
});

test('done stops at item resolution when no item is supplied', () => {
  const f = fixture();
  try {
    const result = f.run({});
    assert.equal(result.value.status, 'stopped');
    assert.equal(result.value.stage, 'resolve_item');
    assert.equal(f.state().mergeCalls, 0);
    assert.equal(f.state().itemUpdates, 0);
  } finally { f.cleanup(); }
});

test('done stops before mutation on missing label, stale head, or ambiguous status', () => {
  for (const [scenario, stage] of [
    [{ label: false }, 'read_item'], [{ stale: true }, 'recheck_request'],
    [{ ambiguous: true }, 'resolve_item_status'], [{ blocked: true }, 'resolve_request'],
  ] as const) {
    const f = fixture(scenario);
    try {
      const result = f.run();
      assert.equal(result.value.status, 'stopped');
      assert.equal(result.value.stage, stage);
      assert.equal(f.state().mergeCalls, 0);
      assert.equal(f.state().itemUpdates, 0);
    } finally { f.cleanup(); }
  }
});

test('done stops before mutation on absent, ambiguous, or foreign request links', () => {
  for (const links of [[], ['https://github.com/acme/repo/pull/7',
    'https://github.com/acme/repo/pull/8'],
  ['https://github.com/other/repo/pull/7']]) {
    const f = fixture({ links });
    try {
      const result = f.run();
      assert.equal(result.value.status, 'stopped');
      assert.equal(f.state().mergeCalls, 0);
      assert.equal(f.state().itemUpdates, 0);
    } finally { f.cleanup(); }
  }
});

test('done reports only the item transition after an observed merge', () => {
  const f = fixture({ failItem: true });
  try {
    const result = f.run();
    assert.equal(result.value.status, 'partial', JSON.stringify(result));
    assert.equal(result.value.stage, 'complete_item');
    assert.equal(result.value.request.state, 'merged');
    assert.match(result.value.remaining, /item ICY-1.*done/);
    assert.equal(f.state().mergeCalls, 1);
  } finally { f.cleanup(); }
});
