import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChildProcess } from 'node:child_process';
import { CodexCliService } from './codex-cli.service.ts';
import { CodexOutputCaptureService } from './codex-output-capture.service.ts';
import { CodexCommandBuilder } from '../builders/codex-command.builder.ts';
import { CodexEventService } from './codex-event.service.ts';
import { TaskResultEntity } from '../entities/task-result.entity.ts';
import { ProviderError } from '../errors/provider.error.ts';
import { MAX_CODEX_OUTPUT_BYTES } from '../config/keys.ts';
import type { CodexRunState } from '../types/provider.types.ts';

const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('Codex events map to common result and usage', () => {
  const events = [
    { type: 'thread.started', thread_id: 'thread-1' },
    { type: 'item.completed', item: { type: 'agent_message', text: 'OK' } },
    {
      type: 'turn.completed',
      usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 2 },
    },
  ];
  assert.deepEqual(new CodexEventService().analyze(events.map((event) => JSON.stringify(event)).join('\n'), { model: 'test', prompt: 'Hello' }).result, new TaskResultEntity({
    text: 'OK',
    model: 'test',
    requestId: 'thread-1',
    usage: { input: 10, cachedInput: 4, output: 2 },
  }));
  assert.equal(new CodexEventService().analyze('{"type":"turn.failed"}', { model: 'test', prompt: 'Hello' }).failure?.code, 'codex_error');
  assert.equal(new CodexEventService().analyze('bad json', { model: 'test', prompt: 'Hello' }).failure?.code, 'invalid_output');
});

test('Codex output limit counts UTF-8 bytes before retaining chunks', async () => {
  const { PassThrough } = await import('node:stream');
  const controller = new AbortController();
  const child = new ChildProcess();
  Object.assign(child, { stdin: new PassThrough(), stdout: new PassThrough() });
  const provider = new CodexCliService({ spawnImpl: () => child as never });
  const result = provider.generate('Hello', { signal: controller.signal });
  const state: CodexRunState = {
    output: '', outputBytes: MAX_CODEX_OUTPUT_BYTES - 2, pendingLine: '', itemCompletedAt: [],
  };
  const capture = new CodexOutputCaptureService();
  capture.append(child, state, 'é');
  assert.equal(state.outputBytes, MAX_CODEX_OUTPUT_BYTES);
  const { failure: failureAtLimit } = state;
  assert.equal(failureAtLimit, undefined);
  capture.append(child, state, 'é');
  const retained = { ...state, itemCompletedAt: [...state.itemCompletedAt] };
  capture.append(child, state, '{"type":"item.completed","item":{}}\n');
  assert.deepEqual(state, retained);
  assert.equal(state.output, 'é');
  assert.equal(state.pendingLine, 'é');
  assert.equal(state.failure?.code, 'output_limit');

  child.stdout!.emit('data', ' '.repeat(MAX_CODEX_OUTPUT_BYTES));
  child.stdout!.emit('data', 'é');
  child.stdout!.emit('data', '{"type":"item.completed","item":{}}\n');
  controller.abort();
  child.emit('error', new Error('late process error'));
  child.emit('close', 1);
  await assert.rejects(result, { code: 'output_limit' });
});

test('Codex uses an ephemeral task with local configuration and a working directory', () => {
  const directory = '/projects/app with spaces';
  const args = new CodexCommandBuilder().build({}, directory);
  assert.equal(args[args.indexOf('-C') + 1], directory);
  assert.ok(args.includes('--ephemeral'));
  assert.ok(args.includes('approval_policy="never"'));
  for (const blocked of [
    '--disable',
    '--ignore-user-config',
    '--sandbox',
    '-m',
    '--dangerously-bypass-approvals-and-sandbox',
  ])
    assert.ok(!args.includes(blocked));
  assert.equal(args.at(-1), '-');
  const defaultArgs = new CodexCommandBuilder().build({});
  assert.equal(defaultArgs[defaultArgs.indexOf('-C') + 1], projectRoot);
  const overridden = new CodexCommandBuilder().build({ model: 'selected', workspace: 'workspace' }, directory);
  assert.equal(overridden[overridden.indexOf('-m') + 1], 'selected');
  assert.ok(overridden.includes('forced_chatgpt_workspace_id="workspace"'));
});

test('Codex cancellation terminates the subprocess group', async (t) => {
  const { spawn } = await import('node:child_process');
  const { existsSync } = await import('node:fs');
  const dir = mkdtempSync(`${tmpdir()}/codex-cancel-test-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    `${dir}/auth.json`,
    JSON.stringify({ tokens: { access_token: 'test-only', account_id: 'wanted' } }),
  );
  const marker = `${dir}/survived`;
  const controller = new AbortController();
  const grandchild = `setTimeout(()=>require('fs').writeFileSync(${JSON.stringify(marker)},'alive'),300)`;
  const script = `const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{stdio:'ignore'}); console.log('ready');setInterval(()=>{},1000)`;
  const provider = new CodexCliService({
    model: 'test',
    workspace: 'wanted',
    directory: dir,
    spawnImpl: (_file, _args, options) => {
      const child = spawn(process.execPath, ['-e', script], options);
      assert.ok(child.stdout);
      child.stdout.once('data', () => controller.abort());
      return child;
    },
  });
  await assert.rejects(provider.generate('Hello', { signal: controller.signal }), {
    code: 'timeout',
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(existsSync(marker), false);
});

test('local CLI uses the same default or explicit directory for -C and cwd', async (t) => {
  const { spawn } = await import('node:child_process');
  const dir = mkdtempSync(`${tmpdir()}/codex-local-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const explicitDirectory = `${dir}/project with spaces`;
  mkdirSync(explicitDirectory);
  const environment = {
    PATH: process.env.PATH,
    HOME: dir,
    CODEX_HOME: `${dir}/config`,
    SSH_AUTH_SOCK: '/host/agent',
  };
  for (const directory of [undefined, explicitDirectory]) {
    const expectedDirectory = directory || projectRoot;
    const provider = new CodexCliService({
      environment,

      spawnImpl: (file, args, options) => {
        assert.equal(file, 'codex');
        assert.equal(options.cwd, expectedDirectory);
        assert.equal(args[args.indexOf('-C') + 1], expectedDirectory);
        assert.deepEqual(options.env, environment);
        assert.ok(args.includes('--ephemeral'));
        return spawn(
          process.execPath,
          [
            '-e',
            `process.stdin.resume();process.stdin.on('end',()=>{
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'OK'}}));
      console.log(JSON.stringify({type:'turn.completed'}));
    })`,
          ],
          options,
        );
      },
    });
    const result = await provider.generate('Hello', { signal: new AbortController().signal, ...(directory ? { directory } : {}) });
    assert.equal(result.text, 'OK');
    assert.equal(result.model, 'configured-default');
  }
});

test('Codex provider returns a content-free summary without writing a report', async (t) => {
  const { spawn } = await import('node:child_process');
  const directory = mkdtempSync(`${tmpdir()}/codex-usage-provider-`);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const provider = new CodexCliService({
    model: 'test',
    spawnImpl: (_file, _args, options) => spawn(process.execPath, ['-e', `
      process.stdin.resume();
      process.stdin.on('end', () => {
        console.log(JSON.stringify({type:'item.completed',item:{type:'command_execution',command:'cat secret-file',aggregated_output:'secret contents',exit_code:null}}));
        console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'OK'}}));
        console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,cached_input_tokens:4,output_tokens:2}}));
      });
    `], options),
  });
  const result = await provider.generate('Execute /work', {
    signal: new AbortController().signal,
    traceId: 'b'.repeat(32),
  });
  const summary = result.codexSummary;
  assert.ok(summary);
  assert.ok(summary.usage);
  assert.equal(summary.usage.input_tokens, 10);
  const firstItem = summary.items[0];
  assert.ok(firstItem);
  assert.equal(firstItem.commandName, 'cat');
  assert.equal(firstItem.exitCode, undefined);
  assert.ok(firstItem.completedAt);
  assert.ok(Number.isFinite(Date.parse(firstItem.completedAt)));
  assert.doesNotMatch(JSON.stringify(summary), /secret-file|secret contents/);
  assert.equal((await import('node:fs')).existsSync(`${directory}/reports`), false);
});

test('Codex provider records item completion arrival times in stream order', async () => {
  const { spawn } = await import('node:child_process');
  const provider = new CodexCliService({
    spawnImpl: (_file, _args, options) => spawn(process.execPath, ['-e', `
      process.stdin.resume();
      process.stdin.on('end', () => {
        console.log(JSON.stringify({type:'item.completed',item:{id:'one',type:'command_execution',command:'pwd',exit_code:0}}));
        setTimeout(() => {
          console.log(JSON.stringify({type:'item.completed',item:{id:'two',type:'command_execution',command:'cat file',exit_code:0}}));
          console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'OK'}}));
          console.log(JSON.stringify({type:'turn.completed'}));
        }, 25);
      });
    `], options),
  });
  const result = await provider.generate('Execute /work', {
    signal: new AbortController().signal,
    traceId: 'd'.repeat(32),
  });
  const summary = result.codexSummary;
  assert.ok(summary);
  const [first, second] = summary.items;
  assert.ok(first?.completedAt);
  assert.ok(second?.completedAt);
  assert.ok(Date.parse(first.completedAt) < Date.parse(second.completedAt));
});

test('failed Codex executions retain available summaries and process error precedence', async () => {
  const { spawn } = await import('node:child_process');
  const completed = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } });
  const cases = [
    { jsonl: '{"type":"turn.failed"}\n', exit: 0, code: 'codex_error', event: 'turn.failed', malformed: 0 },
    { jsonl: `${completed}\n{"type":"turn.completed","usage":{"input_tokens":"bad"}}\n`, exit: 0,
      code: 'invalid_output', event: 'item.completed', malformed: 1 },
    { jsonl: `${completed}\n{"type":`, exit: 0, code: 'invalid_output', event: 'item.completed', malformed: 1 },
    { jsonl: `${completed}\n{"type":"turn.completed"}\n`, exit: 2,
      code: 'codex_error', event: 'turn.completed', malformed: 0 },
    { jsonl: '{"type":"turn.completed","usage":{"input_tokens":"bad"}}', exit: 2,
      code: 'codex_error', event: undefined, malformed: 1 },
    { jsonl: '', exit: 2, code: 'codex_error', event: undefined, malformed: 0 },
  ];
  for (const scenario of cases) {
    const provider = new CodexCliService({
      spawnImpl: (_file, _args, options) => spawn(process.execPath, ['-e', `
        process.stdin.resume();
        process.stdin.on('end', () => {
          process.stdout.write(${JSON.stringify(scenario.jsonl)});
          process.exitCode = ${scenario.exit};
        });
      `], options),
    });
    await assert.rejects(provider.generate('Execute /work', {
      signal: new AbortController().signal,
      traceId: 'c'.repeat(32),
    }), (error: unknown) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.code, scenario.code);
      if (!scenario.jsonl) {
        assert.equal(error.codexSummary, undefined);
        return true;
      }
      assert.ok(error.codexSummary);
      assert.equal(error.codexSummary.usage, null);
      assert.equal(error.codexSummary.malformedLines, scenario.malformed);
      if (scenario.event) assert.equal(error.codexSummary.eventCounts[scenario.event], 1);
      return true;
    });
  }
});


test('Codex launches from PATH with the repository default and request directory', async (t) => {
  const directory = mkdtempSync(`${tmpdir()}/codex-path-`);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(`${directory}/codex`, `#!${process.execPath}
    process.stdin.resume();
    process.stdin.on('end', () => {
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',
        text:JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)})}}));
      console.log(JSON.stringify({type:'turn.completed'}));
    });
  `, { mode: 0o755 });
  const provider = new CodexCliService({ environment: { PATH: directory } });
  for (const requested of [undefined, directory]) {
    const result = await provider.generate('Hello', {
      signal: new AbortController().signal, ...(requested ? { directory: requested } : {}),
    });
    const { cwd, args } = JSON.parse(result.text);
    assert.equal(cwd, realpathSync(requested ?? projectRoot));
    assert.equal(args[args.indexOf('-C') + 1], requested ?? projectRoot);
  }
});
