import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';

const from = '2026-01-15T10:00:00Z';
const until = '2026-01-15T11:00:00Z';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'cleanup-command-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of [
    'commands/cleanup.ts', 'commands/cleanup-clone.ts', 'commands/cleanup-remote.ts',
    'commands/cleanup-budget.ts', 'commands/cleanup-sandbox.ts', 'commands/sandbox-teardown.ts', 'commands/conversation-files.ts',
    'src/config/keys.ts', 'commands/resolve-local-project-directory.ts', 'commands/read-item.ts', 'commands/resolve-item-provider.ts',
    'commands/resolve-existing-item.ts', 'providers/linear/search-items.ts', 'providers/clickup/search-items.ts',
    'providers/item-destination.ts',
    'providers/clickup/read-item.ts', 'providers/linear/read-item.ts',
    'providers/clickup/cleanup-items.ts', 'providers/linear/cleanup-items.ts',
    'providers/cleanup-request.ts', 'providers/github/cleanup-request.ts',
    'providers/gitlab/cleanup-request.ts', 'providers/github/resolve-version-repository.ts',
    'providers/gitlab/resolve-version-repository.ts',
  ]) {
    const destination = join(root, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(import.meta.dirname, '..', file), destination);
  }
  writeFileSync(join(root, 'agent-workflows.yaml'), 'item:\n  provider: linear\n');
  const configure = (file: string, search: string, replacement: string) => {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(search, replacement));
  };
  configure('commands/cleanup.ts', 'join(homedir(),', 'join(' + JSON.stringify(root) + ',');
  configure('commands/cleanup-sandbox.ts', 'join(homedir(),', 'join(' + JSON.stringify(root) + ',');
  writeFileSync(join(root, 'commands', 'resolve-local-project-directory.ts'),
    'export const configuredPaths = () => []; export const inspectConfigured = () => ({ repositories: [], incomplete: false });');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  return {
    root,
    tool(name: string, source: string) {
      writeFileSync(join(bin, name), '#!/usr/bin/env node\n' + source, { mode: 0o755 });
    },
    run(...args: string[]) {
      return spawnSync(process.execPath, [join(root, 'commands', 'cleanup.ts'), ...args], {
        encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLEANUP_FIXTURE: root },
      });
    },
  };
}

function run(t: TestContext, ...args: string[]) {
  return fixture(t).run(...args);
}

test('succeeds with an empty result before activation', t => {
  const runResult = run(t, 'select', from, until, '2026-01-15T11:30:00Z');
  assert.equal(runResult.status, 0, runResult.stderr);
  assert.deepEqual(JSON.parse(runResult.stdout), { provider: 'linear', items: [] });
});

test('returns a JSON error for an invalid interval', t => {
  const result = run(t, 'select', until, from, from);
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).error, /completed cleanup interval/);
});

test('returns the same JSON error shape if the item provider changed before cleanup', t => {
  const result = run(t, 'clean', JSON.stringify({ provider: 'clickup', items: ['item-1'] }));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { error: 'The item provider changed after selection.' });
});

test('continues independent deliveries and retries a failed deletion on a successful empty cycle', t => {
  const f = fixture(t);
  f.tool('linear', `
    if (process.argv[2] === 'api') {
      console.log(JSON.stringify({data: {issue: {id: 'item-1', identifier: 'A-1', state: {type: 'completed'}}}}));
    } else {
      console.log(JSON.stringify({labels: [], comments: [
        {id: 'backlink', body: 'Draft PR: https://github.com/acme/main-repo/pull/7'},
        {id: 'result', body: '## Work result\\nhttps://github.com/acme/other-repo/pull/8 https://github.com/acme/other-repo/pull/8 https://github.com/acme/other-repo/pull/9'},
      ]}));
    }
  `);
  f.tool('gh', `
    if (process.argv.includes('graphql')) {
      const repository = [process.argv.find(arg => arg.startsWith('owner=')),
        process.argv.find(arg => arg.startsWith('name='))].map(arg => arg.split('=')[1]).join('/');
      console.log(JSON.stringify({data: {repository: {nameWithOwner: repository,
        ref: {associatedPullRequests: {nodes: [], pageInfo: {hasNextPage: false}}}}}}));
      process.exit(0);
    }
    const request = process.argv.at(-1);
    const match = /repos\\/(acme\\/[\\w-]+)\\/pulls\\/(\\d+)$/.exec(request);
    if (!match) { console.log('[]'); process.exit(0); }
    const [, full_name, number] = match;
    const repo = {id: full_name.includes('main') ? 1 : 2, full_name, default_branch: 'develop'};
    console.log(JSON.stringify({number: Number(number), state: number === '9' ? 'open' : 'closed',
      merged: number === '7', head: {sha: 'b'.repeat(40), ref: 'branch-' + number, repo},
      base: {ref: 'develop', repo}}));
  `);
  f.tool('git', `
    const fs = require('node:fs');
    const { join } = require('node:path');
    const args = process.argv.slice(2);
    const owner = process.env.CLEANUP_FIXTURE;
    if (args[0] === 'check-ref-format') process.exit(0);
    if (args.includes('--symref')) { console.log('ref: refs/heads/develop\\tHEAD'); process.exit(0); }
    const ref = args.at(-1).replace(/^:/, '');
    const key = ref.split('/').at(-1);
    if (args[0] === 'ls-remote') {
      if (fs.existsSync(join(owner, 'deleted-' + key))) process.exit(2);
      console.log('d'.repeat(40) + '\\t' + ref);
      process.exit(0);
    }
    if (args[0] === 'push') {
      if (!args.includes('--force-with-lease=' + ref + ':' + 'd'.repeat(40))) process.exit(3);
      if (key === 'branch-7' && !fs.existsSync(join(owner, 'retry'))) {
        fs.writeFileSync(join(owner, 'retry'), '');
        console.error('temporary rejection');
        process.exit(1);
      }
      fs.writeFileSync(join(owner, 'deleted-' + key), '');
      process.exit(0);
    }
    process.exit(1);
  `);
  const first = f.run('clean', JSON.stringify({ provider: 'linear', items: ['item-1'] }));
  assert.equal(first.status, 0, first.stderr);
  const started = JSON.parse(first.stdout);
  assert.match(started.error, /temporary rejection/);
  assert.deepEqual(started.results.map((result: {outcome?: string}) => result.outcome),
    [undefined, 'remote removed', 'open']);

  const retry = f.run('clean', JSON.stringify({ provider: 'linear', items: [] }));
  assert.equal(retry.status, 0, retry.stderr);
  const finished = JSON.parse(retry.stdout);
  assert.equal(finished.error, undefined);
  assert.deepEqual(finished.results.map((result: {outcome?: string}) => result.outcome),
    ['remote removed', 'open']);
});

test('an empty cycle tears down completed sandboxes based on current item state', t => {
  const f = fixture(t);
  f.tool('linear', `
    const { id } = JSON.parse(process.argv[process.argv.indexOf('--variables-json') + 1]);
    console.log(JSON.stringify({data: {issue: {state: {type: id}}}}));
  `);
  const parent = join(realpathSync(f.root), 'sandboxes');
  for (const id of ['completed', 'started', 'canceled']) {
    const root = join(parent, 'aw-sandbox-' + id);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, '.sandbox-owner.json'), JSON.stringify({
      version: 1, id: 'aw-11111111-1111-1111-1111-111111111111', root, item_id: id,
      repositories: [], docker: null, ports: [],
    }));
  }
  const result = f.run('clean', JSON.stringify({ provider: 'linear', items: [] }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).error, undefined);
  assert.equal(existsSync(join(parent, 'aw-sandbox-completed')), false);
  assert.equal(existsSync(join(parent, 'aw-sandbox-started')), true);
  assert.equal(existsSync(join(parent, 'aw-sandbox-canceled')), true);
});

test('Kestra runs cleanup after an empty selection and routes malformed and failed results', () => {
  const cleanFlow = readFileSync(new URL('../orchestration/clean.yaml', import.meta.url), 'utf8');
  const envelope = (stdout: string) => JSON.stringify({ stdout, stderr: '' });
  const task = cleanFlow.slice(cleanFlow.indexOf('          - id: clean\n'), cleanFlow.indexOf('          - id: clean-error'));
  const errorTask = cleanFlow.slice(cleanFlow.indexOf('          - id: clean-error'), cleanFlow.indexOf('      - id: sleep'));
  const [clean] = [...task.matchAll(/jq\('([\s\S]*?)'\)/g)].map(match => match[1]!);
  const [selectionError, cleanupError, selectionMessage, cleanupMessage] =
    [...errorTask.matchAll(/jq\('([\s\S]*?)'\)/g)].map(match => match[1]!);
  function evaluate(program: string, response: string) {
    return execFileSync('jq', ['-r', program], { input: JSON.stringify(response), encoding: 'utf8' }).trim();
  }
  const empty = envelope('{"provider":"linear","items":[]}');
  assert.equal(evaluate(clean!, empty), 'true');
  assert.equal(evaluate(selectionError!, empty), 'false');
  assert.equal(evaluate(selectionMessage!, empty), '');
  assert.equal(evaluate(cleanupError!, envelope('{"results":[]}')), 'false');
  assert.equal(evaluate(cleanupError!, envelope('{"results":[],"error":"branch failed"}')), 'true');
  assert.equal(evaluate(cleanupMessage!, envelope('{"results":[],"error":"branch failed"}')), 'branch failed');
  for (const invalid of ['', 'bad response', envelope('{"error":"selection failed"}'), envelope('{"items":1}')]) {
    assert.equal(evaluate(clean!, invalid), 'false');
    assert.equal(evaluate(selectionError!, invalid), 'true');
    assert.notEqual(evaluate(selectionMessage!, invalid), '');
  }
  assert.equal(evaluate(cleanupError!, ''), 'true');
});
