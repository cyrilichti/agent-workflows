import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, cpSync, copyFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Exercise the flow's jq program with the toJson encoding applied to the
// HTTP response body. This checks routing without starting a Kestra instance.
const flow = readFileSync(new URL('../orchestration/work.yaml', import.meta.url), 'utf8');
const cleanFlow = readFileSync(new URL('../orchestration/clean.yaml', import.meta.url), 'utf8');
const selection = flow.slice(flow.indexOf('          - id: has-item'), flow.indexOf('                - id: has-project'));
const filter = selection.match(/jq\('([\s\S]*?)'\)/)?.[1];
assert.ok(filter, 'Selection switch must contain its jq filter');
const projectSelection = flow.slice(flow.indexOf('                - id: has-project'), flow.indexOf('                  cases:', flow.indexOf('                - id: has-project')));
const projectFilter = projectSelection.match(/jq\('([\s\S]*?)'\)/)?.[1];
assert.ok(projectFilter, 'Project switch must contain its jq filter');
const envelope = (stdout: string) => JSON.stringify({ stdout, stderr: '' });
function selectionRoute(body: string): string {
  return execFileSync('jq', ['-r', filter!], {
    input: JSON.stringify(body), encoding: 'utf8',
  }).trim();
}
function projectRoute(body: string): string {
  return execFileSync('jq', ['-r', projectFilter!], {
    input: JSON.stringify(body), encoding: 'utf8',
  }).trim();
}

test('Kestra flows launch with a single integer interval input defaulting to five minutes', () => {
  for (const source of [flow, cleanFlow]) {
    const inputs = source.slice(source.indexOf('inputs:\n'), source.indexOf('\nconcurrency:'));
    assert.deepEqual([...inputs.matchAll(/^  - id: (\S+)$/gm)].map((match) => match[1]), ['intervalSeconds']);
    assert.match(inputs, /^    type: INT$/m);
    assert.match(inputs, /^    defaults: 300$/m);
  }
});

test('Kestra routes invalid selection responses and waits after failed attempts', () => {
  for (const body of ['invalid', 'null', '{}', '{"name":" "}',
    '{"status":"no eligible item","extra":true}', '{"text":"{}"}']) {
    assert.equal(selectionRoute(envelope(body)), 'error', body);
  }
  assert.match(flow, /id: start\s+type: io\.kestra\.plugin\.core\.flow\.AllowFailure/);
  assert.match(flow, /uri: '\{\{ envs\.bridge_url \}\}\/scripts'/);
  assert.match(selection, /cases:\s+item:\s+- id: project/);
  const noItem = flow.slice(flow.indexOf('\n              no-item:'), flow.indexOf('\n              error:'));
  assert.match(noItem, /type: io\.kestra\.plugin\.core\.output\.OutputValues/);
  assert.match(noItem, /values: \{\}/);
  assert.doesNotMatch(noItem, /log\.Log|execution\.Fail|message:/);
  assert.match(flow, /error:\s+- id: next-error\s+type: io\.kestra\.plugin\.core\.execution\.Fail/);
  assert.match(flow, /\n      - id: sleep\s+type: io\.kestra\.plugin\.core\.flow\.Sleep/);
});

test('Kestra sandbox routes an active reservation past delivery and ticket notification', () => {
  const sandboxFlow = readFileSync(new URL('../orchestration/sandbox.yaml', import.meta.url), 'utf8');
  const sandboxError = sandboxFlow.slice(sandboxFlow.indexOf('- id: sandbox-error'), sandboxFlow.indexOf('- id: work\n'));
  const work = sandboxFlow.slice(sandboxFlow.indexOf('- id: work\n'), sandboxFlow.indexOf('- id: is-success'));
  const errorFilter = sandboxError.match(/jq\('([\s\S]*?)'\)/)?.[1];
  const workFilter = work.match(/jq\('([\s\S]*?)'\)/)?.[1];
  assert.ok(errorFilter);
  assert.ok(workFilter);
  for (const [task, nextTask] of [['is-success', 'work-error'], ['notify', 'sleep']]) {
    const taskStart = sandboxFlow.indexOf(`- id: ${task}\n`);
    const section = sandboxFlow.slice(taskStart, sandboxFlow.indexOf(`- id: ${nextTask}\n`, taskStart));
    assert.equal(section.match(/jq\('([\s\S]*?)'\)/)?.[1]?.replace(/\s+/g, ' '),
      workFilter.replace(/\s+/g, ' '), task);
  }

  const completed = (text: unknown) => JSON.stringify({ status: 'completed', text: JSON.stringify(text) });
  const prepared = completed({ status: 'prepared', sandbox_context: {} });
  const failed = completed({ status: 'failed', stage: 'preflight', reason: 'failed validation' });
  const jq = (filter: string, input: unknown) => execFileSync('jq', ['-r', filter], {
    input: JSON.stringify(input), encoding: 'utf8',
  }).trim();
  for (const [body, expected] of [
    [prepared, 'work'],
    [completed({ status: 'already_active' }), 'skip'],
    [completed({ status: 'already_active', sandbox_context: {} }), 'error'],
    [completed({ status: 'prepared' }), 'error'],
    [failed, 'error'],
    [completed('invalid'), 'error'],
    [JSON.stringify({ status: 'failed', text: '{"status":"already_active"}' }), 'error'],
    ['', 'error'],
  ]) {
    const route: string = jq(errorFilter, body) === 'true' ? 'error' : jq(workFilter, body) === 'true' ? 'work' : 'skip';
    assert.equal(route, expected);
  }

  const notificationFilter = sandboxFlow.match(/def scriptResult:([\s\S]*?)'\)/)?.[1];
  assert.ok(notificationFilter);
  const message = (preparation: string) => jq('def scriptResult:' + notificationFilter, {
    preparation, delivery: JSON.stringify({ text: 'Work report' }), project: '',
  });
  assert.equal(message(prepared), 'Work report');
  assert.equal(message(failed), 'Sandbox preparation failed at preflight: failed validation');
});

test('Kestra preserves result logging, publication, and delay for all work outcomes', () => {
  const resultSwitch = flow.slice(flow.indexOf('                      - id: is-success'),
    flow.indexOf('                    no-project:'));
  const resultFilter = resultSwitch.match(/jq\('([\s\S]*?)'\)/)?.[1];
  assert.ok(resultFilter);
  for (const [text, expected] of [
    ['inspection completed without findings; agent-inspected applied', 'success'],
    ['inspection published; agent-inspected applied', 'success'],
    ['inspection incomplete; agent-inspected not applied', 'partial'],
    ['inspection failed; agent-inspected not applied', 'partial'],
    ['unrecognized result', 'error'],
    ['inspection published; inspection incomplete; agent-inspected applied', 'error'],
  ]) {
    const route = execFileSync('jq', ['-r', resultFilter], {
      input: JSON.stringify({ code: 200, body: JSON.stringify({ text }) }), encoding: 'utf8',
    }).trim();
    assert.equal(route, expected, text);
  }
  const partial = resultSwitch.slice(resultSwitch.indexOf('                          partial:'),
    resultSwitch.indexOf('                          success:'));
  assert.match(partial, /type: io\.kestra\.plugin\.core\.log\.Log/);
  assert.match(partial, /level: WARN/);
  assert.match(partial, /message: \|-[\s\S]*fromJson\(outputs\['work'\]\.body\)\.text/);
  assert.doesNotMatch(partial, /allowFailure|errorMessage|execution\.Fail/);
  assert.match(resultSwitch, /id: work-error\s+type: io\.kestra\.plugin\.core\.execution\.Fail/);
  assert.match(resultSwitch, /errorMessage: \|-[\s\S]*outputs.work.code[\s\S]*outputs.work.body/);
  assert.match(resultSwitch, /id: work-sucess\s+type: io\.kestra\.plugin\.core\.log\.Log/);
  assert.match(resultSwitch, /message: Work completed successfully; inspection completed and agent-inspected was applied to the selected item\./);
  assert.match(flow, /\n      - id: notify\n[\s\S]*publish-item-comment\.ts[\s\S]*\n      - id: sleep\n/);
  assert.match(flow, /condition: '\{\{ false \}\}'/);
});

test('Kestra parses project stdout and calls the generic endpoint', () => {
  assert.equal(projectRoute(envelope('{"path":"/projects/example"}')), 'project');
  assert.equal(projectRoute(envelope('{"status":"not found"}')), 'no-project');
  assert.equal(projectRoute(envelope('{"status":"search incomplete"}')), 'no-project');
  for (const body of ['invalid', '{}', '{"path":" "}', '{"status":"other"}',
    '{"path":"/projects/example","status":"not found"}', '{"text":"{\\"path\\":\\"/projects/example\\"}"}']) {
    assert.equal(projectRoute(envelope(body)), 'error', body);
  }
  const projectTask = flow.slice(flow.indexOf('                - id: project\n'), flow.indexOf('                - id: has-project'));
  assert.match(projectTask, /uri: '\{\{ envs\.bridge_url \}\}\/scripts'/);
  assert.match(projectTask, /"path": vars\.commandsDirectory ~ "\/resolve-local-project-directory.ts"/);
  assert.match(projectTask, /"args": \[fromJson\(fromJson\(outputs\.next\.body\).stdout\).list,/);
  assert.match(projectTask, /fromJson\(fromJson\(outputs\.next\.body\).stdout\).id/);
  assert.doesNotMatch(projectTask, /"prompt"|"requestId"/);
  assert.match(flow, /"directory": fromJson\(fromJson\(outputs\.project\.body\).stdout\).path/);
  assert.doesNotMatch(flow, /fromJson\(fromJson\(outputs\.project\.body\)\.text\)/);
});

test('Kestra rejects malformed script envelopes', () => {
  for (const body of ['invalid', 'null', '{}', '{"stdout":null}', '{"stdout":{}}',
    '{"status":"no eligible item"}', '{"path":"/projects/example"}']) {
    assert.equal(selectionRoute(body), 'error', body);
    assert.equal(projectRoute(body), 'error', body);
  }
  assert.match(flow, /variables:\n  commandsDirectory: commands/);
  assert.match(flow, /"path": vars\.commandsDirectory ~ "\/select-next-item.ts"/);
});
for (const commandsDirectory of ['commands', '.agents/commands']) {
  test(`bridge and Kestra execute project scripts from ${commandsDirectory}`, { timeout: 15_000 }, async (t) => {
    const portReservation = createServer();
    portReservation.listen(0, '127.0.0.1');
    await once(portReservation, 'listening');
    const address = portReservation.address();
    assert.ok(address && typeof address !== 'string');
    const port = address.port;
    portReservation.close();
    await once(portReservation, 'close');

    const directory = mkdtempSync(join(tmpdir(), 'bridge-start-'));
    const commands = join(directory, commandsDirectory);
    const linearProvider = join(directory, commandsDirectory === 'commands' ? '' : '.agents', 'providers', 'linear');
    mkdirSync(commands, { recursive: true });
    mkdirSync(linearProvider, { recursive: true });
    copyFileSync(fileURLToPath(new URL('../commands/select-next-item.ts', import.meta.url)), join(commands, 'select-next-item.ts'));
    copyFileSync(fileURLToPath(new URL('../commands/resolve-local-project-directory.ts', import.meta.url)),
      join(commands, 'resolve-local-project-directory.ts'));
    copyFileSync(fileURLToPath(new URL('../commands/resolve-item-provider.ts', import.meta.url)), join(commands, 'resolve-item-provider.ts'));
    copyFileSync(fileURLToPath(new URL('../commands/read-item.ts', import.meta.url)), join(commands, 'read-item.ts'));
    for (const provider of ['linear', 'clickup']) {
      const path = join(directory, commandsDirectory === 'commands' ? '' : '.agents', 'providers', provider);
      mkdirSync(path, { recursive: true });
      copyFileSync(fileURLToPath(new URL(`../providers/${provider}/read-item.ts`, import.meta.url)), join(path, 'read-item.ts'));
    }
    copyFileSync(fileURLToPath(new URL('../providers/item-destination.ts', import.meta.url)), join(linearProvider, '..', 'item-destination.ts'));
    copyFileSync(fileURLToPath(new URL('../providers/linear/select-next-item.ts', import.meta.url)), join(linearProvider, 'select-next-item.ts'));
    writeFileSync(join(directory, 'agent-workflows.yaml'), 'item:\n  provider: linear\n');
    const repository = join(directory, 'boutique');
    const api = join(directory, 'boutique-api');
    mkdirSync(join(repository, '.git'), { recursive: true });
    mkdirSync(join(api, '.git'), { recursive: true });
    const codexHome = join(directory, 'codex-home');
    mkdirSync(codexHome);
    writeFileSync(join(codexHome, 'config.toml'), [repository, api]
      .map(path => `[projects.${JSON.stringify(path)}]\ntrust_level = "trusted"\n`).join('\n'));
    const bin = join(directory, 'bin');
    mkdirSync(bin);
    const fixture = join(directory, 'linear.json');
    const itemComments = join(directory, 'item-comments.json');
    writeFileSync(itemComments, '[]');
    writeFileSync(join(bin, 'linear'), `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (args[0] === 'api' && args.includes('--variable')) {
  process.stdout.write(JSON.stringify({ data: { issue: { id: 'issue-1',
    identifier: 'EX-1', state: { type: 'unstarted' }, team: {}, project: null } } }));
} else if (args[0] === 'issue') {
  process.stdout.write(JSON.stringify({ title: 'Ready item', description: '',
    url: 'https://linear.test/issue-1', labels: [],
    comments: JSON.parse(readFileSync(process.env.NEXT_CLI_ITEM_COMMENTS, 'utf8')) }));
} else process.stdout.write(readFileSync(process.env.NEXT_CLI_FIXTURE, 'utf8'));
`, { mode: 0o755 });
    writeFileSync(fixture, JSON.stringify({ data: { issues: { nodes: [{
      id: 'issue-1', title: 'Ready item', url: 'https://linear.test/issue-1',
      updatedAt: '2026-01-01T00:00:00Z', state: { name: 'Backlog' }, project: { name: 'Project' },
      inverseRelations: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
      labels: { nodes: [{ name: 'agent-planned' }], pageInfo: { hasNextPage: false, endCursor: null } },
    }] } } }));
    const token = 'test-only-token-'.repeat(4);
    writeFileSync(join(directory, '.env'), [
      'LANGFUSE_PUBLIC_KEY=test-public',
      'LANGFUSE_SECRET_KEY=test-secret',
      `SECRET_BRIDGE_TOKEN=${Buffer.from(token).toString('base64')}`,
      `BRIDGE_PORT=${port}`,

    ].join('\n'));

    cpSync(fileURLToPath(new URL('.', import.meta.url)), join(directory, 'src'), { recursive: true });
    const entry = join(directory, 'src/server.ts');
    const child = spawn(process.execPath, [entry], {
      cwd: directory,
      env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: process.env.HOME,
        NEXT_CLI_FIXTURE: fixture, NEXT_CLI_ITEM_COMMENTS: itemComments,
        CODEX_HOME: codexHome },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    t.after(async () => {
      if (child.exitCode === null) child.kill('SIGTERM');
      await closed;
      rmSync(directory, { recursive: true, force: true });
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Bridge did not start: ${stderr}`)), 10_000);
      let stdout = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        if (!stdout.includes('Local bridge ready on port')) return;
        clearTimeout(timeout);
        resolve();
      });
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timeout);
        reject(new Error(`Bridge exited (${code}): ${stderr}`));
      });
    });

    const url = `http://127.0.0.1:${port}`;
    const health = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3_000) });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok', provider: 'codex', inferenceEnabled: true });
    const unauthorized = await fetch(url, { method: 'POST', body: 'Hello', signal: AbortSignal.timeout(3_000) });
    assert.equal(unauthorized.status, 401);
    const scriptRequest = (path: string, args: string[] = []) => fetch(`${url}/scripts`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify({ path: `${commandsDirectory}/${path}`, args }), signal: AbortSignal.timeout(3_000),
    });
    const projectRequest = (list: string) => scriptRequest('resolve-local-project-directory.ts', [list, 'issue-1']);
    const nextRequest = () => scriptRequest('select-next-item.ts');
    const resolved = await projectRequest('Boutique');
    assert.equal(resolved.status, 200);
    assert.deepEqual(JSON.parse((await resolved.json()).stdout), { path: realpathSync(repository) });
    writeFileSync(itemComments, JSON.stringify([
      { id: 'boutique-mr', body: 'Draft MR: https://git.example/acme/boutique/-/merge_requests/42' },
      { id: 'api-mr', body: 'Draft MR: https://git.example/acme/boutique-api/-/merge_requests/68' },
    ]));
    const withLinks = await projectRequest('Boutique');
    assert.equal(withLinks.status, 200);
    const linkedBody = await withLinks.text();
    assert.deepEqual(JSON.parse(JSON.parse(linkedBody).stdout), { path: realpathSync(repository) });
    assert.equal(projectRoute(linkedBody), 'project');
    writeFileSync(itemComments, '[]');
    const missing = await projectRequest('unmatched');
    assert.equal(missing.status, 200);
    assert.deepEqual(JSON.parse((await missing.json()).stdout), { status: 'not found' });
    const selected = await nextRequest();
    assert.equal(selected.status, 200);
    const selectedBody = await selected.text();
    assert.equal(selectionRoute(selectedBody), 'item');
    assert.deepEqual(JSON.parse(JSON.parse(selectedBody).stdout), {
      name: 'Ready item', id: 'issue-1', url: 'https://linear.test/issue-1', list: 'Project',
    });
    // These are the actual field expressions used by the project/work prompts.
    for (const field of ['id', 'list']) {
      const expression = new RegExp(`fromJson\\(fromJson\\(outputs.next.body\\).stdout\\)\\.${field}`, 'g');
      assert.ok(flow.match(expression)?.length, `${field} must use parsed stdout`);
    }
    assert.doesNotMatch(flow, /fromJson\(fromJson\(outputs.next.body\).text\)/);
    writeFileSync(fixture, JSON.stringify({ data: { issues: { nodes: [] } } }));
    const empty = await nextRequest();
    assert.equal(empty.status, 200);
    const emptyBody = await empty.text();
    assert.equal(selectionRoute(emptyBody), 'no-item');
    assert.deepEqual(JSON.parse(JSON.parse(emptyBody).stdout), { status: 'no eligible item' });
    writeFileSync(fixture, 'invalid');
    const failed = await nextRequest();
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'script_failed' });
    writeFileSync(join(commands, 'resolve-local-project-directory.ts'), 'process.exit(2);\n');
    const failedProject = await projectRequest('Boutique');
    assert.equal(failedProject.status, 502);
    assert.deepEqual(await failedProject.json(), { error: 'script_failed' });

    const started = join(directory, 'script-started');
    const survived = join(directory, 'script-survived');
    const grandchild = `require('fs').writeFileSync(${JSON.stringify(started)}, 'ready');
      setTimeout(() => require('fs').writeFileSync(${JSON.stringify(survived)}, 'alive'), 600);`;
    writeFileSync(join(commands, 'wait.ts'), `
      import { spawn } from 'node:child_process';
      spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' });
      setInterval(() => {}, 1000);
    `);
    const running = scriptRequest('wait.ts');
    const deadline = Date.now() + 2_000;
    while (!existsSync(started) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(existsSync(started), 'Script descendant must be running before shutdown');
    child.kill('SIGTERM');
    const cancelled = await running;
    assert.equal(cancelled.status, 503);
    assert.deepEqual(await cancelled.json(), { error: 'script_cancelled' });
    await Promise.race([
      closed,
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error('Bridge did not stop promptly')), 2_000);
        closed.then(() => clearTimeout(timer));
      }),
    ]);
    await new Promise(resolve => setTimeout(resolve, 700));
    assert.equal(existsSync(survived), false);

  });
}


test('Kestra inference deadlines leave time for connection, traces and response', () => {
  const conversation = readFileSync(new URL('../orchestration/conversation.yaml', import.meta.url), 'utf8');
  for (const [yaml, taskId, endId] of [
    [flow, 'work', 'is-success'],
    [conversation, 'process-message', 'publish-reply'],
  ] as const) {
    const task = yaml.slice(yaml.indexOf(`- id: ${taskId}\n`), yaml.indexOf(`- id: ${endId}\n`));
    assert.match(task, /"timeoutMs": 3600000/);
    const taskMinutes = Number(task.match(/timeout: PT(\d+)M/)?.[1]);
    const readMinutes = Number(task.match(/readIdleTimeout: PT(\d+)M/)?.[1]);
    const connectSeconds = Number(task.match(/connectTimeout: PT(\d+)S/)?.[1]);
    assert.ok(readMinutes * 60_000 > 3_600_000 + 5_000);
    assert.ok(taskMinutes * 60_000 > readMinutes * 60_000 + connectSeconds * 1_000);
  }
});
