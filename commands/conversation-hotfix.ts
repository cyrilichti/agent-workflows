import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { readFileSync } from 'node:fs';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { conversationDirectory, conversationQueueDirectory, hotfixStatePath, identifier, readHistory } from './conversation-files.ts';
import { conversationReplyConfig, readConversationWork } from './conversation-message.ts';
import { conversationReplyId, type ConversationPublisher } from './conversation-answer.ts';
import { hotfixProjects, verifyHotfixProject } from './conversation-hotfix-project.ts';
import { hotfixPlanPath, planRevision, prepareHotfixWorktree, verifyHotfixWorktree } from './conversation-hotfix-worktree.ts';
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

export function matchesHotfixApproval(text: string, token: string) {
  return text.trim().toLowerCase() === token;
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
      const id = identifier(input.project);
      if (checkpoint?.context.project && checkpoint.context.project !== id) {
        throw new Error('Hotfix project changed after selection.');
      }
      const project = verifyHotfixProject(message.event, id);
      hotfix.project = id;
      save();
      return { status: 'verified', project };
    }
    const origin = checkpoint?.origin ?? message.event.event_id;
    const projectWorktree = (prepare = false) => {
      const project = verifyHotfixProject(message.event, identifier(hotfix.project));
      const { platform, conversation_id, thread_id, user_id } = message.event;
      const identity = JSON.stringify([platform, conversation_id, thread_id, user_id, origin, project.id]);
      const folder = join(conversationDirectory, 'worktrees');
      const path = prepare ? prepareHotfixWorktree(project, folder, identity) : verifyHotfixWorktree(project, folder, identity);
      return { ...project, path };
    };
    if (operation === 'worktree') return { status: 'prepared', worktree: projectWorktree(true) };
    if (operation === 'pause') {
      const question = boundedText(answer);
      const next = readHotfixCheckpoint(input.checkpoint, question);
      next.origin = origin;
      if (hotfix.project) next.context.project = hotfix.project;
      if (next.stage === 'approval') {
        const worktree = projectWorktree();
        const path = hotfixPlanPath(worktree.path, boundedText(next.context.plan, 256), worktree.commands.startsWith('.agents/'));
        const token = randomBytes(5).toString('hex');
        next.approval = { token, revision: planRevision(path) };
        // The worker writes a localized confirmation instruction ending with the placeholder.
        if (!question.includes('{approval_code}')) throw new Error('Hotfix approval code placeholder is missing.');
        next.question = boundedText(question.replaceAll('{approval_code}', token) + '\n\n' + readFileSync(path, 'utf8'));
      }
      hotfix.checkpoint = next;
      message.answer = next.question;
      save();
      return { status: 'paused' };
    }
    if (operation === 'progress') {
      const approval = checkpoint?.approval;
      if (checkpoint?.stage !== 'approval' || !approval || !matchesHotfixApproval(message.event.text, approval.token)) {
        return { status: 'approval_required' };
      }
      const worktree = projectWorktree();
      const path = hotfixPlanPath(worktree.path, boundedText(checkpoint.context.plan, 256), worktree.commands.startsWith('.agents/'));
      if (planRevision(path) !== approval.revision) return { status: 'plan_changed' };

      const attempted = Boolean(hotfix.progress);
      if (!hotfix.progress) {
        hotfix.progress = { answer: boundedText(answer), published: false };
        save();
      }
      if (!hotfix.progress.published) {
        const adapter: { publishConversationReply: ConversationPublisher } =
          await import(new URL(`../providers/${provider}/conversation.ts`, import.meta.url).href);
        await adapter.publishConversationReply(message.event, hotfix.progress.answer,
          conversationReplyId(message.event, 'hotfix-progress'), conversationReplyConfig(), attempted);
        hotfix.progress.published = true;
        save();
      }
      return { status: 'published' };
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
