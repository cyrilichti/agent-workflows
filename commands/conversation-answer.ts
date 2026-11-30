import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eventMarker, hasEventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
import { lookupOperations, runLookup, type Lookup, type LookupResult } from './conversation-lookup.ts';
import type { ConversationProject } from './conversation-projects.ts';
import type { ConversationEvent, QueuedMessage } from './conversation-queue.ts';

type ReplyConfig = { providerUrl: string; botUserId: string; botToken: string };
type AnswerConfig = ReplyConfig & {
  historyDirectory: string;
  modelUrl: string;
  bridgeToken: string;
  projects?: (conversation: string) => ConversationProject[];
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

type ConversationInput = {
  text: string;
  projects?: string[];
  evidence?: (Lookup & LookupResult)[];
};

function modelPrompt(history: string, input: ConversationInput, instructions: string) {
  const directory = new URL('../skills/conversation/', import.meta.url);
  const skill = readFileSync(new URL('SKILL.md', directory), 'utf8').split('---').slice(2).join('---').trim();
  const references = ['references/thread.md', 'references/project.md']
    .map(file => readFileSync(new URL(file, directory), 'utf8').trim());
  const render = (context: string) => `${[skill, ...references, instructions].join('\n\n')}\n\nConversation input (JSON)\n${JSON.stringify({ history: context, ...input })}`;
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

async function askModel(config: AnswerConfig, event: ConversationEvent, history: string,
  input: ConversationInput, instructions: string, round: number,
  deadline: number, fetchImpl: typeof fetch) {
  const prompt = modelPrompt(history, input, instructions);
  if (!prompt) return 'Ce message est trop long pour un seul échange. Peux-tu le raccourcir ?';

  const directory = mkdtempSync(join(tmpdir(), 'conversation-model-'));
  try {
    const remaining = Math.max(1, deadline - Date.now());
    const body = JSON.stringify({
      requestId: 'chat-' + modelId(event.platform, event.conversation_id, event.event_id, String(round)).slice(0, 32),
      directory, prompt, timeoutMs: remaining,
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
      signal: AbortSignal.timeout(remaining + 1_000),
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
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function lookupRequest(reply: string): Lookup | undefined {
  try {
    const request = JSON.parse(reply) as Lookup | null;
    if (request && typeof request.project === 'string' && lookupOperations.includes(request.operation) &&
      (request.value === undefined || typeof request.value === 'string')) return request;
  } catch {
    // A normal threaded reply is plain text.
  }
}

async function generateAnswer(config: AnswerConfig, event: ConversationEvent, history: string, fetchImpl: typeof fetch) {
  const deadline = Date.now() + 120_000;
  const input = { text: event.text };
  const reply = await askModel(config, event, history, input,
    'If the project lookup playbook applies, return exactly {"lookup":true}. Otherwise return the reply.', 0,
    deadline, fetchImpl);
  if (!/^\{\s*"lookup"\s*:\s*true\s*\}$/.test(reply)) return reply;

  const projects = config.projects?.(event.conversation_id) ?? [];
  const evidence: (Lookup & LookupResult)[] = [];
  const projectInput = { ...input, projects: projects.map(project => project.project), evidence };
  const instructions = 'Use the available project names and the thread to identify the relevant project. ' +
    'Ask a focused question only if choosing among plausible projects would change the answer. ' +
    'For a lookup return only {"project":"one listed name","operation":"operation name","value":"optional argument"}. ' +
    'Operations: files, search-code (literal text), file (tracked path), git-status, local-branches, ' +
    'item (ticket reference), item-search (title text), item-list, repository, branches (remote), ' +
    'request (PR/MR number), requests. There are up to three lookups. Reply in plain text when you can answer. ' +
    'If no project applies or a lookup is empty or failed, report the limitation.';
  for (let round = 1; round <= 3; round++) {
    const answer = await askModel(config, event, history, projectInput, instructions, round, deadline, fetchImpl);
    const lookup = lookupRequest(answer);
    if (!lookup) return answer;
    const project = projects.find(candidate => candidate.project === lookup.project);
    const result = project ? await runLookup(project, lookup, deadline) : { status: 'error' as const };
    evidence.push({ ...lookup, ...result });
  }
  const answer = await askModel(config, event, history, projectInput,
    'Return only the threaded reply in plain text. Report any empty or failed lookups relevant to the question.',
    4, deadline, fetchImpl);
  return lookupRequest(answer) ? 'Les informations disponibles ne suffisent pas pour répondre.' : answer;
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

  recordTurn(history, event, message.answer);
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  const identity = [event.platform, event.conversation_id, event.event_id];
  const replyId = 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
  await publish(event, message.answer, replyId, config, attempted, fetchImpl);
}
