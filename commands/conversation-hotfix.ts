import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { readFileSync } from 'node:fs';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { conversationDirectory, conversationQueueDirectory, hotfixStatePath, identifier, readHistory } from './conversation-files.ts';
import { readConversationWork } from './conversation-message.ts';
import { hotfixProjects, verifyHotfixProject } from './conversation-hotfix-project.ts';
import { dispatchHotfix, enterHotfix, routeHotfix, withClaimedMessage, type HotfixCheckpoint } from './conversation-queue.ts';

export function boundedText(value: unknown, limit = 8192) {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > limit) {
    throw new Error('Missing or oversized Hotfix text.');
  }
  return value.trim();
}

export function readHotfixCheckpoint(input: unknown, question: string): HotfixCheckpoint {
  if (!input || typeof input !== 'object') throw new Error('Expected a Hotfix checkpoint.');
  const { stage, context } = input as HotfixCheckpoint;
  if (!['project', 'report', 'plan', 'approval', 'refinement'].includes(stage) ||
      !context || typeof context !== 'object' || Array.isArray(context) ||
      Buffer.byteLength(JSON.stringify(context)) > 8192) throw new Error('Invalid Hotfix checkpoint.');
  return { stage, context, question };
}

async function run(operation: string, input: Record<string, unknown>, provider: string) {
  const { reference, attempt, answer } = readConversationWork(input, provider);
  const scope = [conversationQueueDirectory, reference, attempt] as const;
  if (operation === 'dispatch') return await dispatchHotfix(...scope) ?? { status: 'skipped' };
  if (operation === 'route') {
    const allowed = await withClaimedMessage(...scope, message => hotfixProjects(message.event).length > 0);
    if (!allowed) return { status: 'unavailable' };
    return { status: await routeHotfix(...scope, boundedText(answer)) ?? 'skipped' };
  }
  const dispatch = identifier(input.dispatch);
  if (operation === 'enter' && await enterHotfix(...scope, dispatch) !== 'entered') return { status: 'skipped' };
  return await withClaimedMessage(...scope, async (message, save) => {
    const hotfix = message.hotfix;
    if (!hotfix?.entered || hotfix.dispatch !== dispatch || message.answer !== undefined) return { status: 'skipped' };
    const previous = readHistory(hotfixStatePath(conversationDirectory, message.event));
    const checkpoint = previous ? JSON.parse(previous) as HotfixCheckpoint | null : null;
    if (operation === 'enter') {
      const projects = hotfixProjects(message.event).map(({ id, name, path }) => ({ id, name, path }));
      return { status: 'entered', projects, checkpoint };
    }
    if (operation === 'project') {
      return { status: 'verified', project: verifyHotfixProject(message.event, identifier(input.project)) };
    }
    if (operation === 'pause') {
      const question = boundedText(answer);
      hotfix.checkpoint = readHotfixCheckpoint(input.checkpoint, question);
      message.answer = question;
      save();
      return { status: 'paused' };
    }
    if (operation === 'finish') {
      message.answer = boundedText(answer);
      save();
      return { status: 'finished' };
    }
    throw new Error('Invalid Hotfix operation.');
  }) ?? { status: 'skipped' };
}

if (import.meta.main) {
  try {
    loadEnvFile(join(PROJECT_ROOT, '.env'));
    const [operation, raw] = process.argv.slice(2);
    const input = JSON.parse(raw ?? readFileSync(0, 'utf8')) as Record<string, unknown>;
    const result = await run(operation ?? '', input, identifier(process.env.CONVERSATION_PROVIDER));
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    // Provider and Git errors can contain credentials. Keep them out of model context.
    process.stdout.write(JSON.stringify({ status: 'failed', reason: 'Hotfix state or project verification failed.' }) + '\n');
    process.exitCode = 1;
  }
}
