import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '../..');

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
  } else if (args[0] === 'task' && args[1] === 'add-tag') {
    output({ success: true });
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
    output({ status: { id: 'active', status: 'En cours', type: 'custom' } });
  } else if (args[0] === 'comment' && args[1] === 'create') {
    output({ id: 'comment-1' });
  } else {
    process.exit(2);
  }
} else if (program === 'linear') {
  if (args[0] === '--no-input' && args[1] === 'api' && input.includes('query FindLabel')) {
    const { name } = JSON.parse(args[3]);
    output({ data: {
      issue: { identifier: 'ITEM-1', team: { id: 'team-1' } },
      issueLabels: { nodes: [{ id: 'label-1', name }], pageInfo: { hasNextPage: false } },
    } });
  } else if (args[0] === '--no-input' && args[1] === 'api') {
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
    ]);
  } else if (args[0] === 'issue' && args[1] === 'update') {
    writeFileSync(join(process.env.TEST_ROOT, 'linear-updated'), '');
  } else if (args[0] === 'issue' && args[1] === 'comment') {
    process.stdout.write('comment-2\\n');
  } else {
    process.exit(2);
  }
} else if (program === 'gh') {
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

export function fixture(itemProvider: 'clickup' | 'linear', versionProvider: 'github' | 'gitlab') {
  const root = mkdtempSync(join(tmpdir(), 'work-commands-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  mkdirSync(join(root, 'commands'));
  for (const name of ['resolve-item-provider', 'resolve-version-repository',
    'transition-item-status', 'create-request', 'link-request-to-item', 'apply-item-label']) {
    copyFileSync(resolve(projectRoot, `commands/${name}.ts`), join(root, 'commands', `${name}.ts`));
  }
  const adapterFiles: Array<[string, string]> = [
    ['clickup', 'transition-item-status'], ['clickup', 'read-item'],
    ['linear', 'transition-item-status'],
    ['clickup', 'add-request-backlink'], ['linear', 'add-request-backlink'],
    ['clickup', 'apply-item-label'], ['linear', 'apply-item-label'],
    ['github', 'create-request'], ['gitlab', 'create-request'],
    ['github', 'resolve-version-repository'], ['gitlab', 'resolve-version-repository'],
  ];
  for (const [provider, name] of adapterFiles) {
    const directory = join(root, 'providers', provider);
    mkdirSync(directory, { recursive: true });
    copyFileSync(resolve(projectRoot, `providers/${provider}/${name}.ts`), join(directory, `${name}.ts`));
  }
  writeFileSync(join(root, 'agent-workflows.yaml'),
    `item:\n  provider: ${itemProvider}\nversion:\n  provider: ${versionProvider}\n`);
  for (const name of ['clickup-cli', 'linear', 'gh', 'glab']) {
    writeFileSync(join(bin, name), fakeCli, { mode: 0o755 });
  }
  const env = { ...process.env, TEST_ROOT: root, PATH: `${bin}:${process.env.PATH}` };
  return {
    root,
    env,
    run(name: string, input: unknown, extraEnv: Record<string, string> = {}) {
      return spawnSync(process.execPath, [join(root, 'commands', name)], {
        cwd: root, env: { ...env, ...extraEnv }, encoding: 'utf8', input: JSON.stringify(input),
      });
    },
    calls() {
      const path = join(root, 'calls.jsonl');
      try {
        return readFileSync(path, 'utf8').trim().split('\n').map(line =>
          JSON.parse(line) as { program: string; args: string[]; input: string });
      } catch {
        return [];
      }
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
