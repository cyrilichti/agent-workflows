import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const gitCli = `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
appendFileSync(join(process.env.TEST_ROOT, 'git.jsonl'), JSON.stringify(args) + '\\n');
function output(text) {
  process.stdout.write(text + '\\n');
}
if (args[0] === 'branch' && args[1] === '--show-current') {
  output(process.env.TEST_DETACHED === '1' ? '' : 'topic');
} else if (args[0] === 'config' && args[1] === '--get') {
  if (args[2] === 'branch.topic.remote') {
    output('origin');
  } else {
    process.exitCode = 1;
  }
} else if (args[0] === 'remote' && args[1] === 'get-url') {
  output('https://github.com/acme/repo.git');
} else if (args[0] === 'remote') {
  output('origin');
} else if (args[0] === 'for-each-ref') {
  for (const name of JSON.parse(process.env.TEST_LOCAL_BRANCHES || '[]')) output('refs/heads/' + name);
} else if (args[0] === 'ls-remote' && args.includes('--heads')) {
  const names = args.at(-1) === 'origin'
    ? process.env.TEST_FETCH_BRANCHES ?? process.env.TEST_REMOTE_BRANCHES
    : process.env.TEST_REMOTE_BRANCHES;
  for (const name of JSON.parse(names || '[]')) output('a'.repeat(40) + '\\trefs/heads/' + name);
} else if (args[0] === 'ls-remote') {
  output('ref: refs/heads/' + (process.env.TEST_DEFAULT_BRANCH || 'main') + '\\tHEAD');
} else if (args[0] === 'status' && process.env.TEST_DIRTY === '1') {
  output(' M file.txt');
} else if (args[0] === 'switch' || args[0] === 'pull' || args[0] === 'fetch' ||
           args[0] === 'status' || args[0] === 'commit' || args[0] === 'push') {
  // Successful Git mutation or clean status.
} else {
  process.stderr.write('Unexpected git command: ' + args.join(' ') + '\\n');
  process.exitCode = 2;
}
`;

const childCommand = `import { appendFileSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const name = basename(process.argv[1]);
const input = JSON.parse(readFileSync(0, 'utf8'));
appendFileSync(join(process.env.TEST_ROOT, 'commands.jsonl'),
  JSON.stringify({ name, input }) + '\\n');
if (name === 'transition-item-status.ts') {
  if (process.env.TEST_TRANSITION_FAILURE === '1') {
    process.stdout.write(JSON.stringify({
      status: 'failed', stage: 'start_item', reason: 'Multiple active statuses are available.',
    }) + '\\n');
    process.exitCode = 1;
  } else {
    process.stdout.write(JSON.stringify({
      status: 'transitioned',
      item_reference: process.env.TEST_MISSING_REFERENCE === '1'
        ? undefined : process.env.TEST_ITEM_REFERENCE || input.item_id,
      resulting_status: { id: 'active', name: 'En cours' },
    }) + '\\n');
  }
} else if (name === 'create-request.ts') {
  process.stdout.write(JSON.stringify({
    status: 'created',
    request: { kind: 'pull_request', url: 'https://github.com/acme/repo/pull/7',
      source_branch: input.source_branch, target_branch: input.target_branch },
  }) + '\\n');
} else if (name === 'link-request-to-item.ts') {
  process.stdout.write(JSON.stringify({ status: 'linked', backlink: { id: 'comment-1' } }) + '\\n');
}
`;

function fixture(sandboxTicket?: string) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'work-new-')));
  const root = sandboxTicket ? join(parent, 'project') : parent;
  if (sandboxTicket) {
    mkdirSync(root);
    writeFileSync(join(parent, '.sandbox-owner.json'), JSON.stringify({
      root: parent, item_id: sandboxTicket, repositories: [{ worktree: root }],
    }));
  }
  const commands = join(root, 'commands');
  const bin = join(root, 'bin');
  mkdirSync(commands);
  mkdirSync(bin);
  for (const name of ['work-new', 'resolve-item-provider',
    'resolve-version-repository', 'resolve-request']) {
    copyFileSync(resolve(`commands/${name}.ts`), join(commands, `${name}.ts`));
  }
  for (const name of ['github', 'gitlab']) {
    const directory = join(root, 'providers', name);
    mkdirSync(directory, { recursive: true });
    for (const module of ['read-request', 'resolve-version-repository']) {
      copyFileSync(resolve(`providers/${name}/${module}.ts`), join(directory, `${module}.ts`));
    }
  }
  writeFileSync(join(root, 'agent-workflows.yaml'),
    'item:\n  provider: linear\nversion:\n  provider: github\n');
  for (const name of ['transition-item-status', 'create-request', 'link-request-to-item']) {
    writeFileSync(join(commands, `${name}.ts`), childCommand);
  }
  writeFileSync(join(bin, 'git'), gitCli, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TEST_ROOT: root };
  return {
    root,
    run(extraEnv: Record<string, string> = {}, itemId = 'ITEM-1', ...options: string[]) {
      return spawnSync(process.execPath, [
        join(commands, 'work-new.ts'),
        itemId, 'Réparer le plan', 'Fix a bug', 'plans/plan.md', ...options,
      ], { cwd: root, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    },
    gitCalls() {
      try {
        return readFileSync(join(root, 'git.jsonl'), 'utf8').trim().split('\n')
          .map(line => JSON.parse(line) as string[]);
      } catch {
        return [];
      }
    },
    commandCalls() {
      try {
        return readFileSync(join(root, 'commands.jsonl'), 'utf8').trim().split('\n')
          .map(line => JSON.parse(line) as { name: string; input: Record<string, unknown> });
      } catch {
        return [];
      }
    },
    cleanup() {
      rmSync(parent, { recursive: true, force: true });
    },
  };
}

test('work-new performs one transition, branch setup, request creation, and backlink', () => {
  const f = fixture();
  try {
    const result = f.run();
    assert.equal(result.status, 0, result.stdout);
    const output = JSON.parse(result.stdout);
    assert.equal(output.branch, 'fix/reparer-le-plan');
    assert.equal(output.target_branch, 'main');
    assert.equal(output.request.url, 'https://github.com/acme/repo/pull/7');
    assert.equal(output.resulting_status.name, 'En cours');
    assert.deepEqual(f.commandCalls().map(call => call.name),
      ['transition-item-status.ts', 'create-request.ts', 'link-request-to-item.ts']);
    assert.deepEqual(f.commandCalls().at(-1)?.input, {
      item_id: 'ITEM-1', request_kind: 'pull_request',
      request_url: 'https://github.com/acme/repo/pull/7',
      plan_reference: 'plans/plan.md',
    });
    assert.deepEqual(f.gitCalls().filter(args => ['fetch', 'switch', 'pull', 'commit', 'push'].includes(args[0]!)), [
      ['fetch', 'origin', 'main'],
      ['switch', '-c', 'fix/reparer-le-plan', 'FETCH_HEAD'],
      ['commit', '--allow-empty', '-m', 'Initialize Réparer le plan'],
      ['push', '--set-upstream', 'origin', 'fix/reparer-le-plan'],
    ]);
  } finally {
    f.cleanup();
  }
});

test('new work creates the same delivery branch from a detached worktree', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_DETACHED: '1' });
    assert.equal(result.status, 0, result.stdout || result.stderr);
    const calls = f.gitCalls();
    assert.ok(calls.some(args => args[0] === 'fetch' && args[1] === 'origin' && args[2] === 'main'));
    assert.ok(calls.some(args => args[0] === 'switch' && args.at(-1) === 'FETCH_HEAD'));
    assert.equal(calls.some(args => args[0] === 'pull' ||
      (args[0] === 'switch' && args[1] === 'main')), false);
  } finally { f.cleanup(); }
});

for (const { branches, defaultBranch, expected } of [
  { branches: ['main'], defaultBranch: 'staging', expected: 'main' },
  { branches: ['master', 'main'], defaultBranch: 'develop', expected: 'main' },
  { branches: ['feature/main', 'master'], defaultBranch: 'develop', expected: 'master' },
]) {
  test(`hotfix uses ${expected} from ${branches.join(', ')} when HEAD is ${defaultBranch}`, () => {
    const f = fixture();
    try {
      const requestRemote = 'https://github.com/acme/repo.git';
      const result = f.run({
        TEST_DEFAULT_BRANCH: defaultBranch,
        TEST_FETCH_BRANCHES: '["staging"]',
        TEST_REMOTE_BRANCHES: JSON.stringify(branches),
      }, 'ITEM-1', '--hotfix');
      assert.equal(result.status, 0, result.stdout || result.stderr);
      assert.equal(JSON.parse(result.stdout).target_branch, expected);
      assert.equal(f.commandCalls().find(call => call.name === 'create-request.ts')?.input.target_branch, expected);
      const calls = f.gitCalls();
      assert.deepEqual(calls.find(args => args[0] === 'ls-remote'),
        ['ls-remote', '--heads', '--', requestRemote, 'refs/heads/main', 'refs/heads/master']);
      assert.deepEqual(calls.find(args => args[0] === 'fetch'),
        ['fetch', '--', requestRemote, `refs/heads/${expected}`]);
      assert.deepEqual(calls.find(args => args[0] === 'switch'),
        ['switch', '-c', 'fix/reparer-le-plan', 'FETCH_HEAD']);
    } finally { f.cleanup(); }
  });
}

test('hotfix stops before branch or request creation when neither exact remote branch exists', () => {
  const f = fixture();
  try {
    const result = f.run({
      TEST_DEFAULT_BRANCH: 'staging',
      TEST_FETCH_BRANCHES: '["main"]',
      TEST_REMOTE_BRANCHES: '["feature/main","feature/master"]',
    }, 'ITEM-1', '--hotfix');
    assert.equal(result.status, 1, result.stdout || result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'prepare_base');
    assert.match(output.reason, /neither a main nor a master branch/);
    assert.equal(f.gitCalls().some(([command]) =>
      ['fetch', 'switch', 'commit', 'push'].includes(command!)), false);
    assert.equal(f.commandCalls().some(call => call.name === 'create-request.ts'), false);
  } finally { f.cleanup(); }
});

test('ordinary delivery still uses the default branch when the remote has main', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_DEFAULT_BRANCH: 'staging', TEST_REMOTE_BRANCHES: '["main"]' });
    assert.equal(result.status, 0, result.stdout || result.stderr);
    assert.equal(JSON.parse(result.stdout).target_branch, 'staging');
    assert.deepEqual(f.gitCalls().find(args => args[0] === 'fetch'), ['fetch', 'origin', 'staging']);
  } finally { f.cleanup(); }
});

test('real Git starts the hotfix at the push repository commit', () => {
  const f = fixture();
  const remotes = mkdtempSync(join(tmpdir(), 'work-new-remotes-'));
  const fetchRemote = join(remotes, 'fetch.git');
  const pushRemote = join(remotes, 'push.git');
  function git(...args: string[]): string {
    const result = spawnSync('git', args, { cwd: f.root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  try {
    git('init', '--initial-branch=staging');
    git('config', 'user.name', 'Work New Test');
    git('config', 'user.email', 'work-new@example.test');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'core.hooksPath', '/dev/null');
    writeFileSync(join(f.root, '.git', 'info', 'exclude'), '*\n');
    git('init', '--bare', '--initial-branch=staging', fetchRemote);
    git('init', '--bare', '--initial-branch=staging', pushRemote);
    git('remote', 'add', 'origin', fetchRemote);
    git('remote', 'set-url', '--push', 'origin', pushRemote);
    git('commit', '--allow-empty', '-m', 'Staging');
    git('push', fetchRemote, 'HEAD:refs/heads/staging', 'HEAD:refs/heads/main');
    git('push', pushRemote, 'HEAD:refs/heads/staging');
    git('commit', '--allow-empty', '-m', 'Production');
    const production = git('rev-parse', 'HEAD');
    git('push', pushRemote, 'HEAD:refs/heads/master');
    git('switch', '--detach', 'HEAD^');

    const result = f.run({ PATH: process.env.PATH! }, 'ITEM-1', '--hotfix');
    assert.equal(result.status, 0, result.stdout || result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.target_branch, 'master');
    assert.equal(output.request.target_branch, 'master');
    assert.equal(git('rev-parse', 'HEAD^'), production);
    assert.equal(git('--git-dir', pushRemote, 'rev-parse', `refs/heads/${output.branch}`),
      git('rev-parse', 'HEAD'));
  } finally {
    f.cleanup();
    rmSync(remotes, { recursive: true, force: true });
  }
});

test('new work chooses a free name before initialization when a local branch is occupied', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_LOCAL_BRANCHES: JSON.stringify(['fix/reparer-le-plan']) });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).branch, 'fix/reparer-le-plan-2');
    assert.equal(f.commandCalls().find(call => call.name === 'create-request.ts')?.input.source_branch,
      'fix/reparer-le-plan-2');
  } finally { f.cleanup(); }
});

test('new work skips remote names and occupied suffixes without modifying existing branches', () => {
  const f = fixture();
  try {
    const result = f.run({
      TEST_LOCAL_BRANCHES: JSON.stringify(['fix/reparer-le-plan-2']),
      TEST_REMOTE_BRANCHES: JSON.stringify(['fix/reparer-le-plan', 'fix/reparer-le-plan-3']),
    });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).branch, 'fix/reparer-le-plan-4');
    assert.deepEqual(f.gitCalls().filter(args => args[0] === 'switch'), [
      ['switch', '-c', 'fix/reparer-le-plan-4', 'FETCH_HEAD'],
    ]);
    assert.equal(f.gitCalls().some(args => args.includes('--force') || args[0] === 'reset'), false);
  } finally { f.cleanup(); }
});

test('new work checks occupied names in the push repository rather than the fetch repository', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_FETCH_BRANCHES: '[]',
      TEST_REMOTE_BRANCHES: JSON.stringify(['fix/reparer-le-plan']) });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).branch, 'fix/reparer-le-plan-2');
  } finally { f.cleanup(); }
});

test('work-new uses the resolved Linear identifier for the request and backlink', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_ITEM_REFERENCE: 'ICY-133' },
      'e1f33d9f-c75b-4570-a5a5-ea1394dc0288');
    assert.equal(result.status, 0, result.stdout);
    const calls = f.commandCalls();
    assert.equal(calls[0]?.input.item_id, 'e1f33d9f-c75b-4570-a5a5-ea1394dc0288');
    assert.equal(calls[1]?.input.item_id, 'ICY-133');
    assert.equal(calls[2]?.input.item_id, 'ICY-133');
  } finally {
    f.cleanup();
  }
});

test('work-new stops before Git when status transition is ambiguous', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_TRANSITION_FAILURE: '1' });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).stage, 'start_item');
    assert.deepEqual(f.commandCalls().map(call => call.name), ['transition-item-status.ts']);
    assert.deepEqual(f.gitCalls(), []);
  } finally {
    f.cleanup();
  }
});

test('work-new stops before changing the item when the version provider is missing', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, 'agent-workflows.yaml'),
      'mcp:\n  item:\n    provider: linear\n  version:\n    provider: github\n');
    const result = f.run();
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'start_item');
    assert.match(output.reason, /Configure version\.provider as github or gitlab/);
    assert.deepEqual(f.gitCalls(), []);
    assert.deepEqual(f.commandCalls(), []);
  } finally {
    f.cleanup();
  }
});

test('work-new stops before Git when transition omits the CLI item reference', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_MISSING_REFERENCE: '1' });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).stage, 'start_item');
    assert.match(JSON.parse(result.stdout).reason, /CLI reference/);
    assert.deepEqual(f.gitCalls(), []);
  } finally {
    f.cleanup();
  }
});

test('work-new stops before branch creation when the base remains dirty', () => {
  const f = fixture();
  try {
    const result = f.run({ TEST_DIRTY: '1' });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).stage, 'prepare_base');
    assert.deepEqual(f.commandCalls().map(call => call.name), ['transition-item-status.ts']);
    assert.equal(f.gitCalls().some(args => args[0] === 'commit' || args[0] === 'push'), false);
  } finally {
    f.cleanup();
  }
});

test('sandbox tickets with the same plan name allocate distinct branches', () => {
  const branches = ['ITEM-1', 'ITEM-2'].map(id => {
    const f = fixture(id);
    try {
      const result = f.run({}, id);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const { branch } = JSON.parse(result.stdout);
      assert.match(branch, /^fix\/reparer-le-plan-[a-f0-9]{20}$/);
      return branch;
    } finally { f.cleanup(); }
  });
  assert.equal(new Set(branches).size, 2);
});

test('a sandbox for another ticket stops before changing ticket status', () => {
  const f = fixture('ITEM-2');
  try {
    assert.equal(f.run().status, 1);
    assert.deepEqual(f.commandCalls(), []);
  } finally { f.cleanup(); }
});
