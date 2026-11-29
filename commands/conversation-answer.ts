import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { identifier, type ConversationConfig, type ConversationEvent } from './conversation-config.ts';
import { ensureDirectory, pathKey, syncDirectory, writeAtomic } from './conversation-files.ts';
import type { QueuedMessage } from './conversation-queue.ts';

export type ConversationPublisher = (
  event: ConversationEvent,
  answer: string,
  replyId: string,
  config: Pick<ConversationConfig, 'providerUrl' | 'botUserId' | 'botToken'>,
  attempted: boolean,
  fetchImpl?: typeof fetch,
) => Promise<void>;

export function historyPath(root: string, event: ConversationEvent) {
  return join(root, identifier(event.platform), pathKey(event.workspace_id), pathKey(event.conversation_id),
    pathKey(event.thread_id), pathKey(event.user_id) + '.md');
}

function openHistory(config: ConversationConfig, event: ConversationEvent) {
  const history = historyPath(config.historyDirectory, event);
  const legacy = historyPath(join(config.stateDirectory, 'memories'), event);
  if (!existsSync(history) && existsSync(legacy)) {
    ensureDirectory(dirname(history));
    renameSync(legacy, history);
    syncDirectory(dirname(history));
    syncDirectory(dirname(legacy));
  }
  return history;
}

function recentHistory(path: string) {
  if (!existsSync(path)) return '';
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const history = Buffer.alloc(Math.min(size, 16_000));
    const bytes = readSync(fd, history, 0, history.length, size - history.length);
    return history.toString('utf8', 0, bytes);
  } finally {
    closeSync(fd);
  }
}

function recordTurn(path: string, event: ConversationEvent, answer: string) {
  const marker = `<!-- event:${event.event_id} -->`;
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (previous.split(/\r?\n/).includes(marker)) return;
  const question = event.text.replaceAll('<!--', '&lt;!--');
  const reply = answer.replaceAll('<!--', '&lt;!--');
  writeAtomic(path, `${previous}${marker}\n\n### User\n\n${question}\n\n### Agent\n\n${reply}\n\n`);
}

function modelPrompt(history: string, text: string) {
  const skill = readFileSync(new URL('../skills/conversation/SKILL.md', import.meta.url), 'utf8').split('---').slice(2).join('---').trim();
  const render = (context: string) => `${skill}\n\nConversation input (JSON)\n${JSON.stringify({ history: context, text })}`;
  const allowance = 16_000 - render('').length;
  if (allowance < 0) return;
  let context = allowance ? history.slice(-allowance) : '';
  let prompt = render(context);
  while (prompt.length > 16_000) {
    context = context.slice(Math.max(1, Math.floor(context.length / 4)));
    prompt = render(context);
  }
  return prompt;
}

// Keep the existing correlation IDs, including the spacing of the prior JSON format.
function modelId(...parts: string[]) {
  return createHash('sha256').update('[' + parts.map(part => JSON.stringify(part)).join(', ') + ']').digest('hex');
}

async function generateAnswer(config: ConversationConfig, event: ConversationEvent, history: string, fetchImpl: typeof fetch) {
  const prompt = modelPrompt(history, event.text);
  if (!prompt) return 'Ce message est trop long pour un seul échange. Peux-tu le raccourcir ?';

  const directory = mkdtempSync(join(tmpdir(), 'conversation-model-'));
  try {
    const body = JSON.stringify({
      requestId: 'chat-' + modelId(event.workspace_id, event.event_id).slice(0, 32),
      directory, prompt, timeoutMs: 120_000,
      trace: {
        name: 'conversation', observationName: 'answer-message',
        tags: [event.platform, 'conversation'],
        sessionId: modelId(event.workspace_id, event.thread_id, event.user_id),
      },
    });
    const deadline = performance.now() + 15_000;
    while (true) {
      const response = await fetchImpl(config.modelUrl, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.bridgeToken, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(125_000),
        redirect: 'error',
      });
      if (response.status === 429 && performance.now() < deadline) {
        await response.body?.cancel();
        await delay(1000);
        continue;
      }
      const result = await response.json() as { status?: string; text?: string };
      if (response.ok && result.status === 'completed' && typeof result.text === 'string' && result.text.trim()) {
        return result.text.trim();
      }
      throw new Error('The model did not return a response. The message remains queued.');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export async function answerMessage(
  message: QueuedMessage,
  path: string,
  config: ConversationConfig,
  publish: ConversationPublisher,
  fetchImpl = fetch,
) {
  if (message.published) return;
  const { event } = message;
  const history = openHistory(config, event);
  if (message.answer === undefined) {
    message.answer = await generateAnswer(config, event, recentHistory(history), fetchImpl);
    writeAtomic(path, JSON.stringify(message));
  }

  recordTurn(history, event, message.answer);
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  const identity = [event.platform, event.workspace_id, event.conversation_id, event.event_id];
  const replyId = 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
  await publish(event, message.answer, replyId, config, attempted, fetchImpl);
  message.published = true;
  writeAtomic(path, JSON.stringify(message));
}
