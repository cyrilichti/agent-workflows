import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { eventMarker, hasEventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
import type { ConversationEvent, QueuedMessage } from './conversation-queue.ts';

export type ReplyConfig = { providerUrl: string; botUserId: string; botToken: string };
type AnswerConfig = ReplyConfig & {
  historyDirectory: string;
  modelUrl: string;
  bridgeToken: string;
};

export type ConversationPublisher = (
  event: ConversationEvent,
  answer: string,
  replyId: string,
  config: ReplyConfig,
  attempted: boolean,
  fetchImpl?: typeof fetch,
) => Promise<void>;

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
  const marker = eventMarker(event.event_id);
  const previous = readHistory(path);
  if (hasEventMarker(previous, event.event_id)) return;
  const question = event.text.replaceAll('<!--', '&lt;!--');
  const reply = answer.replaceAll('<!--', '&lt;!--');
  writeAtomic(path, `${previous}${marker}\n\n### User\n\n${question}\n\n### Agent\n\n${reply}\n\n`);
}

function modelPrompt(history: string, text: string) {
  const directory = new URL('../skills/conversation/', import.meta.url);
  const skill = readFileSync(new URL('SKILL.md', directory), 'utf8').split('---').slice(2).join('---').trim();
  const contextFiles = [
    '../../rules/default-language.md',
    '../../rules/git-authorization.md',
    '../../rules/user-facing-output.md',
    'references/checkout.md',
    'references/thread.md',
    'references/item.md',
    'references/version.md',
  ];
  const supportingContent = contextFiles
    .map(file => readFileSync(new URL(file, directory), 'utf8').trim());
  const instructions = [skill, 'The required rules and linked procedures are already loaded below.',
    ...supportingContent].join('\n\n');
  const render = (context: string) => `${instructions}\n\nConversation input (JSON)\n${JSON.stringify({ history: context, text })}`;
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

function modelId(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

async function generateAnswer(config: AnswerConfig, event: ConversationEvent, history: string, fetchImpl: typeof fetch) {
  const prompt = modelPrompt(history, event.text);
  if (!prompt) return 'Ce message est trop long pour un seul échange. Peux-tu le raccourcir ?';

  const body = JSON.stringify({
    requestId: 'chat-' + modelId(event.platform, event.conversation_id, event.event_id).slice(0, 32),
    prompt, timeoutMs: 120_000,
    trace: {
      name: 'conversation', observationName: 'answer-message',
      tags: [event.platform, 'conversation'],
      sessionId: modelId(event.platform, event.conversation_id, event.thread_id, event.user_id),
    },
  });
  const response = await fetchImpl(config.modelUrl, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.bridgeToken, 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(125_000),
    redirect: 'error',
  });
  if (response.ok) {
    const result = await response.json() as { status?: string; text?: string };
    if (result.status === 'completed' && typeof result.text === 'string' && result.text.trim()) {
      return result.text.trim();
    }
  } else {
    await response.body?.cancel();
  }
  throw new Error('The model did not return a response. The message remains queued.');
}

export async function answerMessage(
  message: QueuedMessage,
  path: string,
  config: AnswerConfig,
  publish: ConversationPublisher,
  fetchImpl = fetch,
) {
  const { event } = message;
  const history = historyPath(config.historyDirectory, event);
  if (message.answer === undefined) {
    message.answer = await generateAnswer(config, event, recentHistory(history), fetchImpl);
    writeAtomic(path, JSON.stringify(message));
  }

  await publishStoredReply(message, path, config, publish, fetchImpl);
}

export async function publishStoredReply(
  message: QueuedMessage,
  path: string,
  config: ReplyConfig & { historyDirectory: string },
  publish: ConversationPublisher,
  fetchImpl = fetch,
) {
  const { event, answer } = message;
  if (answer === undefined) throw new Error('No saved conversation answer.');
  const history = historyPath(config.historyDirectory, event);
  recordTurn(history, event, answer);
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  const identity = [event.platform, event.conversation_id, event.event_id];
  const replyId = 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
  await publish(event, answer, replyId, config, attempted, fetchImpl);
}
