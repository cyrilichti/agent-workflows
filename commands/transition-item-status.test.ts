import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const fakeCli = `#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const program = basename(process.argv[1]);
const args = process.argv.slice(2);
const input = readFileSync(0, 'utf8');
appendFileSync(join(process.env.TEST_ROOT, 'calls.jsonl'), JSON.stringify({ program, args, input }) + '\\n');

function output(value) {
  process.stdout.write(JSON.stringify(value) + '\\n');
}

if (program === 'clickup-cli') {
  if (args[0] === 'task' && args[1] === 'get') {
    output({ status: { status: 'Ouvert', type: 'open' }, list: { id: 'list-1' } });
  } else if (args[0] === 'list' && args[1] === 'get') {
    const statuses = [
      { id: 'open', status: 'Ouvert', type: 'open' },
      { id: 'active', status: 'En cours', type: 'custom' },
      { id: 'done', status: 'Terminé', type: 'closed' },
    ];
    if (process.env.TEST_AMBIGUOUS === '1') {
      statuses.push({ id: 'other-active', status: 'En examen', type: 'custom' });
    }
    output({ statuses });
  } else if (args[0] === 'task' && args[1] === 'update') {
    output({ status: args.includes('Terminé')
      ? { id: 'done', status: 'Terminé', type: 'closed' }
      : { id: 'active', status: 'En cours', type: 'custom' } });
  } else {
    process.exit(2);
  }
} else if (program === 'linear') {
  if (args[0] === '--no-input' && args[1] === 'api') {
    const updated = existsSync(join(process.env.TEST_ROOT, 'linear-updated'));
    output({ data: { issue: {
      identifier: process.env.TEST_LINEAR_IDENTIFIER || 'ITEM-1',
      state: updated
        ? { id: 'active', name: 'In Progress', type: 'started' }
        : { id: 'todo', name: 'À faire', type: 'unstarted' },
      team: { id: 'team-1', key: 'TEAM' },
    } } });
  } else if (args[0] === 'team' && args[1] === 'states') {
    output([
      { id: 'todo', name: 'À faire', type: 'unstarted' },
      { id: 'active', name: 'In Progress', type: 'started' },
      { id: 'review', name: 'In Review', type: 'started' },
      { id: 'development', name: 'Development', type: 'started' },
      { id: 'complete', name: 'Done', type: 'completed' },
      { id: 'closed', name: 'Canceled', type: 'canceled' },
    ]);
  } else if (args[0] === 'issue' && args[1] === 'update') {
    writeFileSync(join(process.env.TEST_ROOT, 'linear-updated'), '');
  } else {
    process.exit(2);
  }
}
`;

function fixture(provider: 'clickup' | 'linear') {
  const root = mkdtempSync(join(tmpdir(), 'transition-item-status-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const file of [
    'commands/resolve-item-provider.ts',
    'commands/transition-item-status.ts',
    'providers/clickup/transition-item-status.ts',
    'providers/item-destination.ts',
    'providers/clickup/read-item.ts',
    'providers/linear/transition-item-status.ts',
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
    run(input: unknown, extraEnv: Record<string, string> = {}) {
      return spawnSync(process.execPath, [join(root, 'commands/transition-item-status.ts')], {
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

test('ClickUp transition uses native status type and stops before mutation on ambiguity', () => {
  const f = fixture('clickup');
  try {
    const input = { item_id: 'ITEM-1' };
    const result = f.run(input);
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.name, 'En cours');
    assert.equal(JSON.parse(result.stdout).item_reference, 'ITEM-1');
    assert.deepEqual(f.calls().at(-1)?.args,
      ['task', 'update', 'ITEM-1', '--status', 'En cours', '--output', 'json']);

    const before = f.calls().length;
    const ambiguous = f.run(input, { TEST_AMBIGUOUS: '1' });
    assert.equal(ambiguous.status, 1);
    assert.match(JSON.parse(ambiguous.stdout).reason, /Multiple active statuses/);
    assert.equal(f.calls().slice(before).some(call => call.args[1] === 'update'), false);
  } finally {
    f.cleanup();
  }
});

test('Linear transition selects In Progress and passes its name to the CLI', () => {
  const f = fixture('linear');
  try {
    const result = f.run({ item_id: 'ITEM-1' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.id, 'active');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ITEM-1', '--state', 'In Progress', '--no-input']);
  } finally {
    f.cleanup();
  }
});

test('Linear transition selects the review status when requested', () => {
  const f = fixture('linear');
  try {
    const result = f.run({ item_id: 'ITEM-1', target_status: 'review' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.category, 'review');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ITEM-1', '--state', 'In Review', '--no-input']);
  } finally {
    f.cleanup();
  }
});

test('Linear transition resolves a UUID to the CLI issue identifier', () => {
  const f = fixture('linear');
  try {
    const result = f.run({
      item_id: 'e1f33d9f-c75b-4570-a5a5-ea1394dc0288',
    }, { TEST_LINEAR_IDENTIFIER: 'ICY-133' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).item_reference, 'ICY-133');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ICY-133', '--state', 'In Progress', '--no-input']);
  } finally {
    f.cleanup();
  }
});

test('closes a rejected proposal using the provider native closed state', () => {
  for (const provider of ['clickup', 'linear'] as const) {
    const f = fixture(provider);
    try {
      const result = f.run({ item_id: 'ITEM-1', target_status: 'closed' });
      assert.equal(result.status, 0, result.stdout);
      assert.equal(JSON.parse(result.stdout).resulting_status.category, 'closed');
      assert.ok(f.calls().find(call => call.args[1] === 'update')?.args
        .includes(provider === 'clickup' ? 'Terminé' : 'Canceled'));
    } finally {
      f.cleanup();
    }
  }
});
