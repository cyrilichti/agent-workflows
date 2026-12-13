import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const plan = '# Fix CTA\n\n## Steps\n\n1. ✓ Fix color\n\n## Validation\n\n- [x] Run tests\n';
const gitCli = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const file = process.env.TEST_REQUEST_STATE;
const head = process.env.TEST_LOCAL_HEAD ?? 'abc';
if (args[0] === 'status') {
} else if (args[0] === 'branch') {
  process.stdout.write('fix/cta\\n');
} else if (args[0] === 'rev-parse') {
  process.stdout.write(head + '\\n');
} else if (args[0] === 'rev-list') {
  process.stdout.write((process.env.TEST_DIVERGED ? '3\\t4' : head === 'abc' ? '0\\t0' : '1\\t0') + '\\n');
} else if (args[0] === 'push') {
  if (process.env.TEST_REJECT_PUSH) {
    process.stderr.write('rejected (non-fast-forward)');
    process.exit(1);
  }
  const state = JSON.parse(readFileSync(file, 'utf8'));
  state.head.sha = head;
  writeFileSync(file, JSON.stringify(state));
} else if (args[0] === 'config') {
  if (args[2] === 'branch.fix/cta.remote') process.stdout.write('origin\\n');
  else process.exitCode = 1;
} else if (args[0] === 'remote') {
  process.stdout.write(process.env.TEST_REMOTE + '\\n');
} else {
  process.stderr.write('Unexpected git command: ' + args.join(' '));
  process.exitCode = 2;
}
`;
const ghCli = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const file = process.env.TEST_REQUEST_STATE;
const state = JSON.parse(readFileSync(file, 'utf8'));
if (args.includes('graphql')) {
  if (state.draft || state.head.sha !== 'def') process.exit(3);
  if (args.includes('--paginate')) {
    const nodes = state.threads;
    process.stdout.write(JSON.stringify([{ data: { repository: { pullRequest: { reviewThreads: { nodes } } } } }]));
  } else {
    const id = args.find(arg => arg.startsWith('id=')).slice(3);
    const thread = state.threads.find(thread => thread.id === id);
    state.resolutions ??= [];
    state.resolutions.push(id);
    thread.isResolved = true;
    writeFileSync(file, JSON.stringify(state));
    process.stdout.write('true');
  }
} else if (args.includes('--slurp')) {
  const comments = args.at(-1).endsWith('/pulls/7/comments?per_page=100') ? state.inline : [];
  process.stdout.write(JSON.stringify([comments]));
} else if (args[0] === 'api' && args.includes('PATCH')) {
  Object.assign(state, JSON.parse(readFileSync(0, 'utf8')));
  writeFileSync(file, JSON.stringify(state));
} else if (args[0] === 'api') {
  process.stdout.write(JSON.stringify(state));
} else if (args[0] === 'pr' && args[1] === 'ready') {
  if (process.env.TEST_FAIL_READY) process.exit(1);
  state.draft = false;
  writeFileSync(file, JSON.stringify(state));
} else {
  process.exitCode = 2;
}
`;
const glabCli = `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const file = process.env.TEST_REQUEST_STATE;
const state = JSON.parse(readFileSync(file, 'utf8'));
if (args[0] === 'api') {
  const path = args.at(-1);
  if (args.includes('PUT')) {
    if (state.draft || !JSON.parse(readFileSync(0, 'utf8')).resolved) process.exit(3);
    const discussion = state.discussions.find(discussion => path.endsWith('/' + discussion.id));
    if (!discussion) process.exit(4);
    discussion.notes.forEach(note => { note.resolved = true; });
    writeFileSync(file, JSON.stringify(state));
    process.stdout.write(JSON.stringify(discussion));
  } else if (path.endsWith('/versions')) {
    process.stdout.write(JSON.stringify([{ head_commit_sha: state.sha, base_commit_sha: 'abc', start_commit_sha: 'abc' }]));
  } else if (path.endsWith('/discussions')) {
    process.stdout.write(JSON.stringify(state.discussions));
  } else if (path.endsWith('/approvals') || path.endsWith('/reviewers')) {
    process.stdout.write('[]');
  } else {
    process.stdout.write(JSON.stringify(state));
  }
} else if (args[0] === 'mr' && args[1] === 'update' && args[2] === '7' &&
    args[3] === '--repo' && args[4] === 'https://gitlab.example/acme/group/repo') {
  if (args[5] === '--description') state.description = args[6];
  else if (args[5] === '--ready') {
    state.draft = false;
    if (args[6] === '--title') state.title = args[7];
  } else process.exit(2);
  writeFileSync(file, JSON.stringify(state));
} else {
  process.exitCode = 2;
}
`;

function fixture(t: test.TestContext, versionProvider: 'github' | 'gitlab' = 'github') {
  const root = mkdtempSync(join(tmpdir(), 'update-request-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'commands'));
  mkdirSync(join(root, 'providers/github'), { recursive: true });
  mkdirSync(join(root, 'providers/gitlab'), { recursive: true });
  mkdirSync(join(root, 'bin'));
  mkdirSync(join(root, 'plans'));
  for (const name of ['update-request', 'resolve-request',
    'resolve-item-provider', 'resolve-version-repository']) {
    copyFileSync(resolve(`commands/${name}.ts`), join(root, 'commands', `${name}.ts`));
  }
  for (const provider of ['github', 'gitlab']) {
    for (const name of ['read-request', 'update-request', 'resolve-version-repository']) {
      copyFileSync(resolve(`providers/${provider}/${name}.ts`),
        join(root, 'providers', provider, `${name}.ts`));
    }
  }
  writeFileSync(join(root, 'plans/cta.plan.md'), plan);
  writeFileSync(join(root, 'agent-workflows.yaml'), `version:\n  provider: ${versionProvider}\n`);
  writeFileSync(join(root, 'bin/git'), gitCli, { mode: 0o755 });
  writeFileSync(join(root, 'bin/gh'), ghCli, { mode: 0o755 });
  writeFileSync(join(root, 'bin/glab'), glabCli, { mode: 0o755 });
  const remote = versionProvider === 'github' ? 'https://github.com/acme/repo' :
    'https://gitlab.example/acme/group/repo';
  const request = versionProvider === 'github' ? {
    number: 7, title: 'Draft: Fix CTA', state: 'open', merged: false, draft: true,
    head: { ref: 'fix/cta', sha: 'abc' }, base: { ref: 'main', sha: 'abc' }, body: '',
    html_url: `${remote}/pull/7`,
  } : {
    iid: 7, title: 'Draft: Fix CTA', state: 'opened', draft: true,
    source_branch: 'fix/cta', target_branch: 'main', sha: 'abc', description: '',
    web_url: `${remote}/-/merge_requests/7`,
  };
  writeFileSync(join(root, 'request.json'), JSON.stringify(request));
  const env = { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`,
    TEST_REQUEST_STATE: join(root, 'request.json'), TEST_REMOTE: `${remote}.git` };
  const context = { plan: 'plans/cta.plan.md', item: { id: 'ITEM-1' }, branch: 'fix/cta',
    request: { request_id: 7 } };
  return {
    root,
    run(input = {}, settings: Record<string, string> = {}) {
      return spawnSync(process.execPath, [join(root, 'commands/update-request.ts')],
        { cwd: root, env: { ...env, ...settings }, input: JSON.stringify({ ...context, ...input }),
          encoding: 'utf8' });
    },
    state() { return JSON.parse(readFileSync(join(root, 'request.json'), 'utf8')); },
    seed(activity: Record<string, unknown>) {
      const file = join(root, 'request.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...activity }));
    },
    planPath: join(root, 'plans/cta.plan.md'),
  };
}

test('request update promotes a completed plan and returns the same request context', (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, 'promoted');
  assert.equal(output.delivery_context.request.request_id, 7);
  assert.equal(f.state().body, plan);
  assert.equal(f.state().draft, false);
  assert.equal(f.state().title, 'Fix CTA');
});

test('request update publishes and promotes the configured GitLab request in a subgroup', (t) => {
  const f = fixture(t, 'gitlab');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, 'promoted');
  assert.equal(output.delivery_context.request.url, 'https://gitlab.example/acme/group/repo/-/merge_requests/7');
  assert.equal(f.state().description, plan);
  assert.equal(f.state().draft, false);
  assert.equal(f.state().title, 'Fix CTA');
});

test('request update accepts completed and cancelled todos', (t) => {
  const f = fixture(t);
  writeFileSync(f.planPath, plan.replace('## Validation', '2. ⊘ Drop obsolete step\n\n## Validation'));
  const result = f.run();
  assert.equal(result.status, 0, result.stdout);
  assert.equal(JSON.parse(result.stdout).status, 'promoted');
});

test('request update refuses pending, in-progress, or all-cancelled plans', (t) => {
  for (const steps of ['1. ✓ Fix color\n2. ○ Open step',
    '1. ✓ Fix color\n2. ◐ Active step', '1. ⊘ Drop obsolete step']) {
    const f = fixture(t);
    writeFileSync(f.planPath, plan.replace('1. ✓ Fix color', steps));
    const result = f.run();
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).stage, 'check_plan');
    assert.equal(f.state().body, '');
  }
});

test('request update stops before mutation when validation is unchecked', (t) => {
  const f = fixture(t);
  writeFileSync(f.planPath, plan.replace('[x]', '[ ]'));
  const result = f.run();
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).stage, 'check_plan');
  assert.equal(f.state().body, '');
  assert.equal(f.state().draft, true);
  assert.equal(existsSync(f.planPath), true);
});

test('publishes pending commits and returns the head now observed on the request', (t) => {
  const f = fixture(t);
  const result = f.run({}, { TEST_LOCAL_HEAD: 'def' });

  assert.equal(result.status, 0, result.stdout);
  assert.equal(JSON.parse(result.stdout).delivery_context.request.head_sha, 'def');
  assert.equal(f.state().head.sha, 'def');
  assert.equal(f.state().body, plan);
  assert.equal(f.state().draft, false);
});

test('promotes explicitly confirmed published work with divergent local history', (t) => {
  const f = fixture(t);
  const result = f.run({ published_head_sha: 'abc' },
    { TEST_LOCAL_HEAD: 'def', TEST_DIVERGED: '1', TEST_REJECT_PUSH: '1' });

  assert.equal(result.status, 0, result.stdout);
  assert.equal(JSON.parse(result.stdout).delivery_context.request.head_sha, 'abc');
  assert.equal(f.state().body, plan);
  assert.equal(f.state().draft, false);
});

test('rejects a published head that no longer matches the request', (t) => {
  const f = fixture(t);
  const result = f.run({ published_head_sha: 'stale' });

  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).stage, 'check_request');
  assert.equal(f.state().body, '');
  assert.equal(f.state().draft, true);
});

test('reports a rejected push before updating the draft request', (t) => {
  const f = fixture(t);
  const result = f.run({}, { TEST_LOCAL_HEAD: 'def', TEST_DIVERGED: '1', TEST_REJECT_PUSH: '1' });

  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).stage, 'push');
  assert.match(JSON.parse(result.stdout).reason, /non-fast-forward/);
  assert.equal(f.state().body, '');
  assert.equal(f.state().draft, true);
});

test('resumes promotion after the description update succeeded', (t) => {
  const f = fixture(t);
  const failed = f.run({}, { TEST_FAIL_READY: '1' });

  assert.equal(failed.status, 1);
  assert.equal(JSON.parse(failed.stdout).stage, 'mark_ready');
  assert.equal(f.state().body, plan);
  assert.equal(f.state().draft, true);

  const resumed = f.run();
  assert.equal(resumed.status, 0, resumed.stdout);
  assert.equal(f.state().body, plan);
  assert.equal(f.state().draft, false);
});

const marker = '<!-- agent-workflows-finding id="RF-001" head="abc" -->';

function correctivePlan(sourceReview?: string) {
  const lines = [
    '2. ✓ Treat RF-001',
    '   ~~~~yaml',
    '   corrective_source:',
    '     workflow: "inspect"',
    '     id: "RF-001"',
    '     head_sha: "abc"',
    '     finding: |-',
    `       ${marker}`,
    '       Severity: blocking',
    ...(sourceReview ? [`       Source review: ${sourceReview}`] : []),
    '   ~~~~',
    '',
    '## Validation',
  ];
  return plan.replace('## Validation', lines.join('\n'));
}

test('resolves only the published GitHub correction and skips the resolved thread on retry', (t) => {
  const f = fixture(t);
  writeFileSync(f.planPath, correctivePlan());
  f.seed({
    inline: [{ id: 1, body: marker, node_id: 'target' }, { id: 2, body: 'Other', node_id: 'other' }],
    threads: ['target', 'other'].map(id => ({
      id, isResolved: false, comments: { nodes: [{ id }] },
    })),
  });

  const failure = f.run({}, { TEST_LOCAL_HEAD: 'def', TEST_REJECT_PUSH: '1' });
  assert.equal(JSON.parse(failure.stdout).stage, 'push');
  assert.equal(f.state().resolutions, undefined);
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = f.run({}, { TEST_LOCAL_HEAD: 'def' });
    assert.equal(result.status, 0, result.stdout);
  }
  assert.deepEqual(f.state().resolutions, ['target']);
});

test('resolves the original GitLab discussion by source note ID', (t) => {
  const f = fixture(t, 'gitlab');
  writeFileSync(f.planPath, correctivePlan('1'));
  f.seed({ discussions: [1, 2].map(id => ({
    id: String(id), notes: [{ id, body: 'Human review', resolvable: true, resolved: false }],
  })) });
  const result = f.run();
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(f.state().discussions.map((entry: { notes: { resolved: boolean }[] }) =>
    entry.notes[0]?.resolved), [true, false]);
});
