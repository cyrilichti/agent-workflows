import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { ConversationInferenceService, conversationPrompt } from './conversation-inference.service.ts';

test('bounds serialized context and preserves the current message', () => {
  const prompt = conversationPrompt('Answer questions', '\\"\n'.repeat(8000) + 'Last answer', 'Follow up')!;
  assert.ok(prompt.length <= 16000);
  const data = JSON.parse(prompt.split('\n').at(-1)!);
  assert.ok(data.history.endsWith('Last answer'));
  assert.equal(data.text, 'Follow up');
  assert.equal(conversationPrompt('Answer questions', '', 'x'.repeat(16001)), undefined);
});

test('runs simultaneous requests in separate read-only workspaces with tool features disabled', async () => {
  const directories = new Set<string>();
  let active = 0;
  let peak = 0;
  const service = new ConversationInferenceService({ environment: { PATH: process.env.PATH, CONVERSATION_SECRET: 'hidden' },
    spawnImpl: (_command, args, options) => {
      assert.ok(args.includes('--ignore-user-config'));
      assert.ok(args.includes('read-only'));
      assert.ok(args.includes('shell_tool') && args.includes('unified_exec') && args.includes('apps'));
      assert.equal(options.env?.CONVERSATION_SECRET, undefined);
      directories.add(String(options.cwd));
      active++;
      peak = Math.max(peak, active);
      const proc = spawn(process.execPath, ['-e', `setTimeout(() => {
        console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'text reply'}}));
        console.log(JSON.stringify({type:'turn.completed'}));
      }, 100)`], options);
      proc.once('close', () => active--);
      return proc;
    },
  });
  assert.deepEqual(await Promise.all(['Alice', 'Bob'].map(text => service.answer('', text, new AbortController().signal))), ['text reply', 'text reply']);
  assert.equal(peak, 2);
  assert.equal(directories.size, 2);
});

test('rejects non-text tool events in response-only mode', async () => {
  const service = new ConversationInferenceService({
    spawnImpl: (_command, _args, options) => spawn(process.execPath, ['-e', `
      console.log(JSON.stringify({type:'item.started',item:{type:'command_execution'}}));
      setInterval(() => {}, 1000);
    `], options),
  });
  await assert.rejects(service.answer('', 'Hello', AbortSignal.timeout(3000)), /non-text action/);
});
