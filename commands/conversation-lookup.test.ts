import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runLookup, type LookupOperation } from './conversation-lookup.ts';

test('bounds checkout reads and uses the configured provider and approved destination', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-lookup-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(root, 'README.md'), 'Project architecture\n');
  writeFileSync(join(root, 'private.txt'), 'untracked value');
  symlinkSync('private.txt', join(root, 'linked.txt'));
  git('add', '--', 'README.md', 'linked.txt');
  for (const cli of ['linear', 'clickup-cli', 'gh', 'glab']) {
    writeFileSync(join(root, cli), `#!${process.execPath}
const args = process.argv.slice(2);
const cli = ${JSON.stringify(cli)};
let result;
if (cli === 'linear' && args[0] === 'api') {
  const query = require('node:fs').readFileSync(0, 'utf8');
  if (args.includes('query=slow')) {
    setTimeout(() => {}, 8000);
    return;
  }
  if (query.includes('SearchItems')) {
    const id = args.find(arg => arg.startsWith('projectId='))?.split('=')[1];
    if (!id) process.exit(1);
    result = { data: { issues: { nodes: [
      { id: 'keep', title: 'Matching ticket', project: { id } },
      { id: 'hide', title: 'Other project', project: { id: 'foreign' } },
    ] } } };
  } else result = { data: { issue: { id: 'one', identifier: 'ABC-1', project: { id: 'foreign' } } } };
} else if (cli === 'linear' && args[1] === 'view') {
  result = { title: 'Private ticket', labels: [], comments: [] };
} else if (cli === 'clickup-cli' && args[1] === 'search' && args.includes('--list')) {
  result = [{ id: 'task', name: 'Matching ticket', list: { id: '123', name: 'List' } }];
} else if (cli === 'clickup-cli' && args[1] === 'list' && args.includes('--list')) {
  result = [{ id: 'task', name: 'Listed ticket' }];
} else if (cli === 'gh' && args.at(-1) === 'repos/owner/repo/pulls/3') {
  result = { number: 3, state: 'closed', merged: true, head: { sha: '123', ref: 'branch' }, base: { ref: 'main' } };
} else if (cli === 'gh' && args.at(-1) === 'repos/owner/repo/branches/release%2Fstable') {
  result = { name: 'release/stable', commit: { sha: '123' } };
} else if (cli === 'glab' && args.at(-1) === 'projects/group%2Frepo/repository/branches?per_page=20') {
  result = [{ name: 'main' }];
} else process.exit(1);
process.stdout.write(JSON.stringify(result));
`, { mode: 0o700 });
  }
  const previous = process.env.PATH;
  const previousGitDir = process.env.GIT_DIR;
  process.env.PATH = root + ':' + previous;
  process.env.GIT_DIR = join(root, 'outside-repository');
  t.after(() => {
    process.env.PATH = previous;
    if (previousGitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previousGitDir;
  });
  let project = { project: 'Test', path: root, itemDestination: '76ceaefa-ff3b-493f-a128-330ad88d827f',
    remote: 'https://github.com/owner/repo.git' };
  const lookup = (operation: LookupOperation, value?: string) =>
    runLookup(project, { project: 'Test', operation, ...(value === undefined ? {} : { value }) },
      Date.now() + 8_000);
  const config = join(root, 'agent-workflows.yaml');
  writeFileSync(config, 'item:\n  provider: linear\nversion:\n  provider: github\n');
  assert.match((await lookup('search-code', 'architecture')).evidence ?? '', /README\.md/);
  assert.equal((await lookup('file', 'README.md')).evidence, 'Project architecture\n');
  assert.equal((await lookup('file', '../private.txt')).status, 'error');
  assert.equal((await lookup('file', 'private.txt')).status, 'empty');
  assert.equal((await lookup('file', 'linked.txt')).status, 'empty');
  assert.equal((await lookup('git-status')).status, 'found');
  const search = await lookup('item-search', 'ticket');
  assert.match(search.evidence ?? '', /Matching ticket/);
  assert.doesNotMatch(search.evidence ?? '', /Other project/);
  assert.equal((await lookup('item', 'ABC-1')).status, 'error');
  assert.match((await lookup('request', '3')).evidence ?? '', /merged/);
  assert.equal((await lookup('request', '4')).status, 'error');
  assert.match((await lookup('branches', 'release/stable')).evidence ?? '', /release\/stable/);
  const slow = await runLookup(project, { project: 'Test', operation: 'item-search', value: 'slow' }, Date.now() + 400);
  assert.deepEqual(slow, { status: 'error' });
  project = { ...project, itemDestination: '123', remote: 'https://gitlab.example/group/repo.git' };
  writeFileSync(config, 'item:\n  provider: clickup\nversion:\n  provider: gitlab\n');
  assert.match((await lookup('item-search', 'ticket')).evidence ?? '', /Matching ticket/);
  assert.match((await lookup('item-list')).evidence ?? '', /Listed ticket/);
  assert.equal((await lookup('branches')).evidence, '["main"]');
});
