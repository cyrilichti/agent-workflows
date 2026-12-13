import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { appendCorrectiveTodos } from './work-todo-plan.ts';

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
if (args[0] === 'api' && args.includes('PUT') && args.at(-1).includes('/reviews/')) {
  const id = Number(args.at(-1).split('/').at(-1));
  if (state.draft || state.head.sha !== 'def') process.exit(3);
  const review = state.test_reviews.find(entry => entry.id === id);
  state.test_resolution_attempts ??= [];
  state.test_resolution_attempts.push(id);
  if (Number(process.env.TEST_FAIL_RESOLUTION) === id) {
    writeFileSync(file, JSON.stringify(state));
    process.exit(1);
  }
  Object.assign(review, JSON.parse(readFileSync(0, 'utf8')));
  writeFileSync(file, JSON.stringify(state));
  process.stdout.write(JSON.stringify(review));
} else if (args[0] === 'api' && args.includes('--slurp')) {
  const entries = args.at(-1).endsWith('/reviews?per_page=100') ? state.test_reviews : [];
  process.stdout.write(JSON.stringify([entries]));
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
if (args[0] === 'api' && args.at(-1) === 'projects/acme%2Fgroup%2Frepo/merge_requests/7') {
  process.stdout.write(JSON.stringify(state));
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
    'resolve-item-provider', 'resolve-version-repository', 'work-todo-plan']) {
    copyFileSync(resolve(`commands/${name}.ts`), join(root, 'commands', `${name}.ts`));
  }
  for (const name of ['review-api', 'review-resolution']) {
    copyFileSync(resolve(`providers/${name}.ts`), join(root, 'providers', `${name}.ts`));
  }
  for (const provider of ['github', 'gitlab']) {
    for (const name of ['read-request', 'update-request', 'resolve-version-repository', 'resolve-review-finding']) {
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
    head: { ref: 'fix/cta', sha: 'abc' }, base: { ref: 'main', sha: 'base' }, body: '',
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
    seedReviews(bodies: string[]) {
      const file = join(root, 'request.json');
      const state = JSON.parse(readFileSync(file, 'utf8'));
      state.test_reviews = bodies.map((body, index) => ({ id: index + 10, body }));
      writeFileSync(file, JSON.stringify(state));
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

test('resolves only published corrections and resumes after partial success', (t) => {
  const f = fixture(t);
  const findings = ['RF-001', 'RF-002', 'RF-003'].map(id => ({
    id, workflow: 'inspect' as const, head_sha: 'abc',
    finding: `<!-- agent-workflows-finding id="${id}" head="abc" -->\n\nSeverity: blocking`,
    todo: `Fix ${id}`,
  }));
  f.seedReviews(findings.map(({ finding }) => finding));
  const pending = appendCorrectiveTodos(plan, findings);
  writeFileSync(f.planPath, pending);
  const settings = { TEST_LOCAL_HEAD: 'def' };
  const unfinished = f.run({}, settings);
  assert.equal(JSON.parse(unfinished.stdout).stage, 'check_plan');
  assert.equal(f.state().test_resolution_attempts, undefined);

  writeFileSync(f.planPath, pending.replace('2. ○', '2. ✓').replace('3. ○', '3. ✓')
    .replace('4. ○', '4. ⊘'));
  const failedPush = f.run({}, { ...settings, TEST_REJECT_PUSH: '1' });
  assert.equal(JSON.parse(failedPush.stdout).stage, 'push');
  assert.equal(f.state().test_resolution_attempts, undefined);

  const partial = f.run({}, { ...settings, TEST_FAIL_RESOLUTION: '11' });
  assert.equal(JSON.parse(partial.stdout).stage, 'resolve_findings');
  assert.match(JSON.parse(partial.stdout).reason, /Finding RF-002 \(abc\)/);
  assert.deepEqual(f.state().test_resolution_attempts, [10, 11]);

  const resumed = f.run({}, settings);
  assert.equal(resumed.status, 0, resumed.stdout);
  assert.equal(JSON.parse(resumed.stdout).status, 'promoted');
  const state = f.state();
  assert.deepEqual(state.test_resolution_attempts, [10, 11, 11]);
  assert.match(state.test_reviews[0].body, /Resolved/);
  assert.match(state.test_reviews[1].body, /Resolved/);
  assert.equal(state.test_reviews[2].body, findings[2]!.finding);
});
