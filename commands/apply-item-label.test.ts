import assert from 'node:assert/strict';
import test from 'node:test';
import { applyItemLabel } from './apply-item-label.ts';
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

if (program === 'clickup-cli' && args[1] === 'add-tag') {
  output({ success: true });
} else if (program === 'linear' && args[0] === '--no-input' && args[1] === 'api' &&
    input.includes('query FindLabel')) {
  const { name } = JSON.parse(args[3]);
  output({ data: {
    issue: { identifier: 'ITEM-1', team: { id: 'team-1' } },
    issueLabels: { nodes: [{ id: 'label-1', name }], pageInfo: { hasNextPage: false } },
  } });
} else if (program !== 'linear' || args[0] !== 'issue' || args[1] !== 'update') {
  process.exit(2);
}
`;

function fixture(provider: 'clickup' | 'linear') {
  const root = mkdtempSync(join(tmpdir(), 'apply-item-label-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  for (const file of [
    'commands/resolve-item-provider.ts',
    'commands/apply-item-label.ts',
    'providers/clickup/apply-item-label.ts',
    'providers/linear/apply-item-label.ts',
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
      return spawnSync(process.execPath, [join(root, 'commands/apply-item-label.ts')], {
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

test('Linear reuses an existing workspace label before adding it to the item', () => {
  const calls: string[][] = [];
  const result = applyItemLabel('linear', { item_id: 'issue-uuid-134', label: 'agent-inspected' },
    (program, args) => {
      calls.push([program, ...args]);
      if (args.includes('api')) {
        return JSON.stringify({ data: { issue: { identifier: 'ICY-134', team: { id: 'team-icy' } }, issueLabels: { nodes: [
          { id: 'label-1', name: 'agent-inspected' },
        ], pageInfo: { hasNextPage: false, endCursor: null } } } });
      }
      return '';
    });
  assert.equal(result.applied, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], ['linear', 'issue', 'update', 'ICY-134',
    '--add-label', 'agent-inspected', '--no-input']);
});

test('Linear reuses an existing team label instead of trying to create a duplicate', () => {
  const calls: string[][] = [];
  const result = applyItemLabel('linear', { item_id: 'ICY-135', label: 'agent-planned' },
    (program, args, input) => {
      calls.push([program, ...args]);
      if (input?.includes('query FindLabel')) {
        if (input.includes('team: {null: true}')) {
          return JSON.stringify({ data: { issueLabels: { nodes: [],
            pageInfo: { hasNextPage: false, endCursor: null } } } });
        }
        return JSON.stringify({ data: { issue: { identifier: 'ICY-135', team: { id: 'team-icy' } },
          issueLabels: { nodes: [{ id: 'label-1', name: 'agent-planned',
            team: { id: 'team-icy' } }],
            pageInfo: { hasNextPage: false, endCursor: null } } } });
      }
      if (input?.includes('mutation CreateLabel')) {
        throw new Error('duplicate label name');
      }
      return '';
    });
  assert.equal(result.applied, true);
  assert.equal(calls.at(-1)?.[1], 'issue');
  assert.equal(calls.some((call) => call.includes('CreateLabel')), false);
});

test('Linear creates a missing workspace label before adding it', () => {
  const calls: string[][] = [];
  const result = applyItemLabel('linear', { item_id: 'ICY-134', label: 'agent-inspected' },
    (program, args, input) => {
      calls.push([program, ...args]);
      if (input?.includes('query FindLabel')) {
        return JSON.stringify({ data: { issue: { identifier: 'ICY-134', team: { id: 'team-icy' } }, issueLabels: { nodes: [],
          pageInfo: { hasNextPage: false, endCursor: null } } } });
      }
      if (input?.includes('mutation CreateLabel')) {
        return JSON.stringify({ data: { issueLabelCreate: { success: true,
          issueLabel: { id: 'label-2', name: 'agent-inspected' } } } });
      }
      return '';
    });
  assert.equal(result.applied, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2]!.slice(0, 4), ['linear', 'issue', 'update', 'ICY-134']);
});

test('Linear stops before item update when label creation is unconfirmed', () => {
  const calls: string[][] = [];
  assert.throws(() => applyItemLabel('linear',
    { item_id: 'ICY-134', label: 'agent-inspected' }, (program, args, input) => {
      calls.push([program, ...args]);
      return input?.includes('query FindLabel')
        ? JSON.stringify({ data: { issue: { identifier: 'ICY-134', team: { id: 'team-icy' } }, issueLabels: { nodes: [],
          pageInfo: { hasNextPage: false, endCursor: null } } } })
        : JSON.stringify({ data: { issueLabelCreate: { success: false } } });
    }), /not confirmed/);
  assert.equal(calls.length, 2);
});

test('ClickUp adds an existing tag and classifies a missing tag', () => {
  const input = { item_id: 'task-1', label: 'agent-inspected' };
  const success = applyItemLabel('clickup', input, (_program, args) => {
    assert.deepEqual(args, ['task', 'add-tag', 'task-1', 'agent-inspected',
      '--output', 'json']);
    return JSON.stringify({ success: true });
  });
  assert.equal(success.applied, true);
  const missing = applyItemLabel('clickup', input, () => {
    throw new Error('Tag not found');
  });
  assert.deepEqual(missing, { status: 'failed', applied: false, reason: 'label_missing' });
});

test('removes a proposal label without replacing other labels or creating a label', () => {
  const input = { item_id: 'ticket', label: 'proposal', operation: 'remove' as const };
  const calls: string[][] = [];
  const result = applyItemLabel('linear', input, (program, args) => {
    calls.push([program, ...args]);
    return args.includes('api') ? '{"data":{"issue":{"identifier":"ICY-1"}}}' : '';
  });
  assert.equal(result.status, 'removed');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], ['linear', 'issue', 'update', 'ICY-1', '--remove-label', 'proposal', '--no-input']);
  assert.equal(applyItemLabel('clickup', input, (program, args) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args, ['task', 'remove-tag', 'ticket', 'proposal', '--output', 'json']);
    return '{"success":true}';
  }).status, 'removed');
});

test('apply-item-label selects the configured item provider', () => {
  for (const provider of ['linear', 'clickup'] as const) {
    const f = fixture(provider);
    try {
      const result = f.run({ item_id: 'ITEM-1', label: 'agent-inspected' });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.deepEqual(JSON.parse(result.stdout), { status: 'applied', applied: true });
      const { program, args } = f.calls().at(-1)!;
      if (provider === 'linear') {
        assert.equal(program, 'linear');
        assert.deepEqual(args, ['issue', 'update', 'ITEM-1', '--add-label', 'agent-inspected', '--no-input']);
      } else {
        assert.equal(program, 'clickup-cli');
        assert.deepEqual(args, ['task', 'add-tag', 'ITEM-1', 'agent-inspected', '--output', 'json']);
      }
    } finally {
      f.cleanup();
    }
  }
});
