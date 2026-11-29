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

if (program === 'clickup-cli' && args[0] === 'comment' && args[1] === 'create') {
  output({ id: 'comment-1' });
} else if (program === 'linear' && args[0] === 'issue' && args[1] === 'comment') {
  process.stdout.write('comment-2\\n');
} else {
  process.exit(2);
}
`;

function fixture(provider: 'clickup' | 'linear') {
  const root = mkdtempSync(join(tmpdir(), 'link-request-to-item-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const file of [
    'commands/resolve-item-provider.ts',
    'commands/link-request-to-item.ts',
    'providers/clickup/add-request-backlink.ts',
    'providers/linear/add-request-backlink.ts',
  ]) {
    const destination = join(root, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(import.meta.dirname, '..', file), destination);
  }
  writeFileSync(join(root, 'agent-workflows.yaml'), `item:\n  provider: ${provider}\n`);
  for (const name of ['clickup-cli', 'linear']) {
    writeFileSync(join(bin, name), fakeCli, { mode: 0o755 });
  }
  const env = { ...process.env, TEST_ROOT: root, PATH: `${bin}:${process.env.PATH}` };
  return {
    run(input: unknown) {
      return spawnSync(process.execPath, [join(root, 'commands/link-request-to-item.ts')], {
        cwd: root, env: env, encoding: 'utf8', input: JSON.stringify(input),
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

test('links exact pull and merge request URLs to the configured item provider', t => {
  const examples = [
    { provider: 'clickup', kind: 'pull_request', url: 'https://github.com/acme/repo/pull/7', prefix: 'Draft PR' },
    { provider: 'linear', kind: 'merge_request', url: 'https://gitlab.example/acme/repo/-/merge_requests/8', prefix: 'Draft MR' },
  ] as const;

  for (const { provider, kind, url, prefix } of examples) {
    const f = fixture(provider);
    t.after(() => f.cleanup());
    const result = f.run({
      item_id: 'ITEM-1', request_kind: kind, request_url: url, plan_reference: 'plans/plan.md',
    });
    const comment = `${prefix}: ${url}\n\nAgent-Workflows-Plan: plans/plan.md`;
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).comment, comment);
    const call = f.calls().at(-1);
    if (provider === 'linear') assert.equal(call?.input, comment);
    else assert.ok(call?.args.includes(comment));
  }
});
