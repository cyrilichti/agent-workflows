import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const fakeCli = `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const program = basename(process.argv[1]);
const args = process.argv.slice(2);
const input = readFileSync(0, 'utf8');
appendFileSync(join(process.env.TEST_ROOT, 'calls.jsonl'), JSON.stringify({ program, args, input }) + '\\n');

function output(value) {
  process.stdout.write(JSON.stringify(value) + '\\n');
}

if (program === 'gh') {
  if (args[0] === 'pr' && args[1] === 'create') {
    process.stdout.write('https://github.com/acme/repo/pull/7\\n');
  } else if (args[0] === 'api') {
    if (process.env.TEST_OBSERVE_FAILURE === '1') {
      process.exit(2);
    }
    output({
      number: 7, state: 'open', draft: true, title: 'ITEM-1: Plan',
      head: { ref: 'fix/plan' }, base: { ref: 'main' },
      body: '', html_url: 'https://github.com/acme/repo/pull/7',
    });
  } else {
    process.exit(2);
  }
} else if (program === 'glab') {
  if (args[0] === 'mr' && args[1] === 'create') {
    process.stdout.write('https://gitlab.example/acme/repo/-/merge_requests/8\\n');
  } else if (args[0] === 'mr' && args[1] === 'view') {
    output({
      iid: 8, state: 'opened', draft: true, title: 'ITEM-1: Plan',
      source_branch: 'fix/plan', target_branch: 'main',
      description: '', web_url: 'https://gitlab.example/acme/repo/-/merge_requests/8',
    });
  } else {
    process.exit(2);
  }
}
`;

function fixture(provider: 'github' | 'gitlab') {
  const root = mkdtempSync(join(tmpdir(), 'create-request-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const file of [
    'commands/resolve-item-provider.ts',
    'commands/create-request.ts',
    'commands/resolve-version-repository.ts',
    'providers/github/create-request.ts',
    'providers/gitlab/create-request.ts',
    'providers/github/resolve-version-repository.ts',
    'providers/gitlab/resolve-version-repository.ts',
  ]) {
    const destination = join(root, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(import.meta.dirname, '..', file), destination);
  }
  writeFileSync(join(root, 'agent-workflows.yaml'), `version:\n  provider: ${provider}\n`);
  for (const name of ['gh', 'glab']) {
    writeFileSync(join(bin, name), fakeCli, { mode: 0o755 });
  }
  const env = { ...process.env, TEST_ROOT: root, PATH: `${bin}:${process.env.PATH}` };
  return {
    root,
    run(input: unknown, extraEnv: Record<string, string> = {}) {
      return spawnSync(process.execPath, [join(root, 'commands/create-request.ts')], {
        cwd: root, env: { ...env, ...extraEnv }, encoding: 'utf8', input: JSON.stringify(input),
      });
    },
    calls(): Array<{ program: string; args: string[]; input: string }> {
      try {
        return readFileSync(join(root, 'calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('GitHub returns the exact created draft request URL', () => {
  const f = fixture('github');
  try {
    const created = f.run({
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    });
    assert.equal(created.status, 0, created.stdout);
    const request = JSON.parse(created.stdout).request;
    assert.equal(request.url, 'https://github.com/acme/repo/pull/7');
    assert.equal(request.kind, 'pull_request');
    assert.equal(request.draft, true);
  } finally {
    f.cleanup();
  }
});

test('request creation reports a missing version provider without loading an undefined adapter', () => {
  const f = fixture('github');
  try {
    writeFileSync(join(f.root, 'agent-workflows.yaml'),
      'mcp:\n  version:\n    provider: github\n');
    const result = f.run({
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan',
    });
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'create_request');
    assert.match(output.reason, /Configure version\.provider as github or gitlab/);
    assert.deepEqual(f.calls(), []);
  } finally {
    f.cleanup();
  }
});

test('request read failure preserves the created URL for recovery', () => {
  const f = fixture('github');
  try {
    const result = f.run({
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    }, { TEST_OBSERVE_FAILURE: '1' });
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'create_request');
    assert.equal(output.created_url, 'https://github.com/acme/repo/pull/7');
    assert.equal(output.request_id, 7);
  } finally {
    f.cleanup();
  }
});

test('GitLab returns the exact created request URL', () => {
  const f = fixture('gitlab');
  try {
    const created = f.run({
      push_remote_url: 'git@gitlab.example:acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    });
    assert.equal(created.status, 0, created.stdout);
    const request = JSON.parse(created.stdout).request;
    assert.equal(request.url, 'https://gitlab.example/acme/repo/-/merge_requests/8');
    assert.equal(request.kind, 'merge_request');
  } finally {
    f.cleanup();
  }
});
