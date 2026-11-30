import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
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

type ThreadContext = { history: string; sourceGrants: string[] };

function recentHistory(path: string, authorized: (grants: string[]) => boolean): ThreadContext {
  const sourceGrants = new Set<string>();
  if (!existsSync(path)) return { history: '', sourceGrants: [] };
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const history = Buffer.alloc(Math.min(size, 16_000));
    const bytes = readSync(fd, history, 0, history.length, size - history.length);
    const records = history.toString('utf8', 0, bytes).split(/(?=^<!-- event:[\w-]+ -->$)/m);
    if (size > history.length && !records[0]?.startsWith('<!-- event:')) records.shift();
    const context = records.filter(record => {
      const marker = /^<!-- scopes:([a-f0-9,]+) -->$/m.exec(record);
      if (!marker) return true;
      const grants = marker[1]!.split(',');
      if (!authorized(grants)) return false;
      for (const grant of grants) sourceGrants.add(grant);
      return true;
    }).join('');
    return { history: context, sourceGrants: [...sourceGrants] };
  } finally {
    closeSync(fd);
  }
}

function recordTurn(path: string, event: ConversationEvent, answer: string, grants: string[]) {
  const marker = eventMarker(event.event_id);
  const previous = readHistory(path);
  if (hasEventMarker(previous, event.event_id)) return;
  const question = event.text.replaceAll('<!--', '&lt;!--');
  const reply = answer.replaceAll('<!--', '&lt;!--');
  const scopeMarker = grants.length ? `\n<!-- scopes:${grants.join(',')} -->` : '';
  writeAtomic(path, `${previous}${marker}${scopeMarker}\n\n### User\n\n${question}\n\n### Agent\n\n${reply}\n\n`);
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

  const remaining = deadline - Date.now();
  if (remaining <= 0) return 'Les informations disponibles ne suffisent pas pour répondre.';
  const body = JSON.stringify({
    requestId: 'chat-' + modelId(event.platform, event.conversation_id, event.event_id, String(round)).slice(0, 32),
    prompt, timeoutMs: remaining, textOnly: true,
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
}

function lookupRequest(reply: string): Lookup | undefined {
  try {
    const request = JSON.parse(reply) as Lookup | null;
    if (request && typeof request.project === 'string' && lookupOperations.includes(request.operation) &&
      (request.value === undefined || typeof request.value === 'string')) return request;
  } catch {
    // A normal threaded reply is plain text.
  }
  return undefined;
}

function projectGrant(project: ConversationProject) {
  return modelId(project.project, project.path, project.itemDestination ?? '', project.remote ?? '');
}

async function generateAnswer(config: AnswerConfig, event: ConversationEvent, context: ThreadContext,
  available: () => ConversationProject[], fetchImpl: typeof fetch) {
  const deadline = Date.now() + 120_000;
  const input = { text: event.text };
  const { history, sourceGrants } = context;
  const reply = await askModel(config, event, history, input,
    'If the project lookup playbook applies, return exactly {"lookup":true}. Otherwise return the reply.', 0,
    deadline, fetchImpl);
  if (!/^\{\s*"lookup"\s*:\s*true\s*\}$/.test(reply)) return { answer: reply, sourceGrants };

  const projects = available();
  for (const project of projects) {
    const grant = projectGrant(project);
    if (!sourceGrants.includes(grant)) sourceGrants.push(grant);
  }
  const evidence: (Lookup & LookupResult)[] = [];
  const projectInput = { ...input, projects: projects.map(project => project.project), evidence };
  const instructions = 'Use the available project names and the thread to identify the relevant project. ' +
    'Ask a focused question only if choosing among plausible projects would change the answer. ' +
    'For a lookup return only {"project":"one listed name","operation":"operation name","value":"optional argument"}. ' +
    'Operations: files, search-code (literal text), file (tracked path), git-status, local-branches, ' +
    'item (ticket reference), item-search (title text), item-list, repository, branches (remote, optional exact branch name), ' +
    'request (PR/MR number), requests. There are up to three lookups. Reply in plain text when you can answer. ' +
    'If no project applies or a lookup is empty or failed, report the limitation.';
  for (let round = 1; round <= 3; round++) {
    const answer = await askModel(config, event, history, projectInput, instructions, round, deadline, fetchImpl);
    const lookup = lookupRequest(answer);
    if (!lookup) return { answer, sourceGrants };
    const project = projects.find(candidate => candidate.project === lookup.project);
    const result = project ? await runLookup(project, lookup, deadline) : { status: 'error' as const };
    evidence.push({ ...lookup, ...result });
  }
  const answer = await askModel(config, event, history, projectInput,
    'Return only the threaded reply in plain text. Report any empty or failed lookups relevant to the question.',
    4, deadline, fetchImpl);
  return {
    answer: lookupRequest(answer) ? 'Les informations disponibles ne suffisent pas pour répondre.' : answer,
    sourceGrants,
  };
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
  let projects: ConversationProject[] | undefined;
  const available = () => projects ??= config.projects?.(event.conversation_id) ?? [];
  const authorized = (grants: string[]) => grants.every(grant => available().some(project => projectGrant(project) === grant));
  if (message.answer === undefined) {
    const result = await generateAnswer(config, event, recentHistory(history, authorized), available, fetchImpl);
    message.answer = result.answer;
    if (result.sourceGrants.length) message.sourceGrants = result.sourceGrants;
    writeAtomic(path, JSON.stringify(message));
  }

  if (message.sourceGrants?.length) {
    projects = undefined;
    if (!authorized(message.sourceGrants)) {
      message.answer = "L’accès au projet n’est plus disponible pour cette conversation.";
      delete message.sourceGrants;
      writeAtomic(path, JSON.stringify(message));
    }
  }
  recordTurn(history, event, message.answer, message.sourceGrants ?? []);
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  const identity = [event.platform, event.conversation_id, event.event_id];
  const replyId = 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
  await publish(event, message.answer, replyId, config, attempted, fetchImpl);
}
