import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { readFileSync } from 'node:fs';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { conversationDirectory, conversationQueueDirectory, hotfixStatePath, identifier, readHistory } from './conversation-files.ts';
import { conversationReplyConfig, readConversationWork } from './conversation-message.ts';
import { conversationReplyId, type ConversationPublisher } from './conversation-answer.ts';
import { hotfixProjects, verifyHotfixProject } from './conversation-hotfix-project.ts';
import { hotfixPlanPath, planRevision, prepareHotfixWorktree, readHotfixPlan, verifyHotfixWorktree } from './conversation-hotfix-worktree.ts';
import { confirmActiveHotfix, confirmHotfixReview, passingHotfixInspection, reserveHotfixPlan, verifyMutation } from './conversation-hotfix-delivery.ts';
import { dispatchHotfix, enterHotfix, routeHotfix, withClaimedMessage, type ConversationEvent, type HotfixCheckpoint } from './conversation-queue.ts';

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

function resultUrl(value: unknown) {
  const url = new URL(boundedText(value, 2048));
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Hotfix result has an invalid URL.');
  }
  return url.href;
}

function pendingHotfix(event: ConversationEvent) {
  const saved = readHistory(hotfixStatePath(conversationDirectory, event));
  return saved ? JSON.parse(saved) as HotfixCheckpoint | null : null;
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
  if (operation === 'enter') {
    let response: { status: 'entered'; projects: { id: string; name: string; path: string }[]; checkpoint: HotfixCheckpoint | null } | undefined;
    const entered = await enterHotfix(...scope, dispatch, message => {
      const hotfix = message.hotfix!;
      const checkpoint = pendingHotfix(message.event);
      hotfix.receipts = checkpoint?.receipts;
      hotfix.checkpoint = checkpoint ?? undefined;
      hotfix.origin = checkpoint?.origin ?? message.event.event_id;
      hotfix.project = checkpoint?.context.project === undefined ? undefined : identifier(checkpoint.context.project);
      hotfix.binding = checkpoint?.binding;
      const projects = hotfixProjects(message.event).map(({ id, name, path }) => ({ id, name, path }));
      response = { status: 'entered', projects, checkpoint };
    });
    return entered === 'entered' ? response : { status: 'skipped' };
  }
  return await withClaimedMessage(...scope, async (message, save) => {
    const hotfix = message.hotfix;
    if (!hotfix?.entered || hotfix.dispatch !== dispatch || message.answer !== undefined) return { status: 'skipped' };
    const checkpoint = pendingHotfix(message.event);
    const origin = hotfix.origin ?? message.event.event_id;
    if (operation === 'project') {
      const id = identifier(input.project);
      if (checkpoint?.context.project && checkpoint.context.project !== id) {
        throw new Error('Hotfix project changed after selection.');
      }
      const project = verifyHotfixProject(message.event, id);
      if (checkpoint?.binding && checkpoint.binding !== project.binding) {
        throw new Error('Hotfix project configuration changed during delivery.');
      }
      hotfix.project = id;
      hotfix.binding = project.binding;
      save();
      return { status: 'verified', project };
    }
    const projectWorktree = (prepare = false) => {
      const project = verifyHotfixProject(message.event, identifier(hotfix.project));
      if (project.binding !== hotfix.binding) throw new Error('Hotfix project configuration changed during delivery.');
      const { platform, conversation_id, thread_id, user_id } = message.event;
      const identity = JSON.stringify([platform, conversation_id, thread_id, user_id, origin, project.id]);
      const folder = join(conversationDirectory, 'worktrees');
      const path = prepare ? prepareHotfixWorktree(project, folder, identity) : verifyHotfixWorktree(project, folder, identity);
      return { ...project, path };
    };
    const approvedPlanMatches = (worktree: ReturnType<typeof projectWorktree>) => {
      if (checkpoint?.stage !== 'approval' || !checkpoint.approval) return false;
      const path = hotfixPlanPath(worktree.path, boundedText(checkpoint.receipts?.plan, 256), worktree.commands.startsWith('.agents/'));
      return planRevision(path) === checkpoint.approval.revision;
    };
    if (operation === 'worktree') return { status: 'prepared', worktree: projectWorktree(true) };
    const receipts = hotfix.receipts ??= {};
    if (operation === 'reserve-plan') {
      if (!receipts.ticket) throw new Error('Save the Hotfix ticket before reserving its plan.');
      receipts.plan ??= reserveHotfixPlan(projectWorktree(), identifier(origin).toLowerCase().replace(/_/g, '-').slice(0, 12));
      save();
      return { status: 'reserved', plan: receipts.plan };
    }
    if (operation === 'before') {
      if (hotfix.mutation) throw new Error('The previous Hotfix write is not confirmed.');
      const worktree = projectWorktree();
      if (input.mutation !== 'ticket' && !approvedPlanMatches(worktree)) return { status: 'plan_changed' };
      hotfix.mutation = verifyMutation(input.mutation, receipts, hotfix.progress?.published === true);
      delete hotfix.checkpoint;
      save();
      return { status: 'recorded' };
    }
    if (operation === 'observe-active') {
      if (!receipts.ticket || hotfix.mutation !== 'plan-publication') throw new Error('Hotfix is not publishing a plan.');
      confirmActiveHotfix(projectWorktree(), receipts.ticket, boundedText(input.status_name, 256));
      hotfix.activeObserved = true;
      save();
      return { status: 'confirmed' };
    }
    if (operation === 'observed') {
      if (!hotfix.mutation || input.mutation !== hotfix.mutation) throw new Error('No matching Hotfix write.');
      if (hotfix.mutation === 'ticket') {
        receipts.ticket = { id: identifier(input.item_id), url: resultUrl(input.url) };
      } else if (hotfix.mutation === 'plan-publication') {
        if (input.published !== true || !hotfix.activeObserved) throw new Error('Hotfix plan publication is unconfirmed.');
        receipts.publishedPlan = true;
      } else {
        const branch = boundedText(input.branch, 256);
        const request_id = input.request_id;
        if (request_id !== undefined && (!Number.isSafeInteger(request_id) || Number(request_id) < 1)) {
          throw new Error('Invalid Hotfix review request identity.');
        }
        receipts.delivery = { branch, ...(request_id === undefined ? {} : {
          request_id: request_id as number, url: resultUrl(input.url),
        }) };
      }
      delete hotfix.mutation;
      save();
      return { status: 'recorded' };
    }
    if (operation === 'pause') {
      if (hotfix.mutation) throw new Error('Cannot pause while a Hotfix write is unconfirmed.');
      const question = boundedText(answer);
      const next = readHotfixCheckpoint(input.checkpoint, question);
      next.origin = origin;
      next.binding = hotfix.binding ?? checkpoint?.binding;
      next.receipts = receipts;
      if (hotfix.project) next.context.project = hotfix.project;
      if (receipts.plan) next.context.plan = receipts.plan;
      if (next.stage === 'approval') {
        const worktree = projectWorktree();
        const path = hotfixPlanPath(worktree.path, boundedText(receipts.plan, 256), worktree.commands.startsWith('.agents/'));
        const token = randomBytes(5).toString('hex');
        const plan = readHotfixPlan(path);
        next.approval = { token, revision: plan.revision };
        // The worker writes a localized confirmation instruction ending with the placeholder.
        if (!question.includes('{approval_code}')) throw new Error('Hotfix approval code placeholder is missing.');
        next.question = boundedText(question.replaceAll('{approval_code}', token) + '\n\n' + plan.text);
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
      if (!approvedPlanMatches(projectWorktree())) return { status: 'plan_changed' };

      const attempted = Boolean(hotfix.progress ?? checkpoint.progress);
      if (!hotfix.progress) {
        hotfix.progress = checkpoint.progress ?? { answer: boundedText(answer), published: false };
        if (hotfix.checkpoint) hotfix.checkpoint.progress = hotfix.progress;
        save();
      }
      if (!hotfix.progress.published) {
        const adapter: { publishConversationReply: ConversationPublisher } =
          await import(new URL(`../providers/${provider}/conversation.ts`, import.meta.url).href);
        const identity = { ...message.event, event_id: origin + '-' + approval.token };
        await adapter.publishConversationReply(message.event, hotfix.progress.answer,
          conversationReplyId(identity, 'hotfix-progress'), conversationReplyConfig(), attempted);
        hotfix.progress.published = true;
        if (hotfix.checkpoint) hotfix.checkpoint.progress = hotfix.progress;
        save();
      }
      return { status: 'published' };
    }
    if (operation === 'inspection') {
      if (hotfix.mutation || !hotfix.progress?.published) throw new Error('Hotfix delivery is unconfirmed.');
      const head = boundedText(input.head, 64);
      const inspection = passingHotfixInspection(receipts.delivery, input.request_id, head, input.findings);
      confirmHotfixReview(projectWorktree(), receipts, head);
      receipts.inspection = inspection;
      save();
      return { status: 'recorded' };
    }
    if (operation === 'finish') {
      const { outcome } = input;
      if (outcome === 'ready') {
        const head = boundedText(input.head, 64);
        if (receipts.inspection?.head !== head || receipts.inspection.request_id !== receipts.delivery?.request_id) {
          throw new Error('Hotfix inspection is not confirmed for this head.');
        }
        confirmHotfixReview(projectWorktree(), receipts, head);
      } else if (outcome === 'waiting' && hotfix.checkpoint && !hotfix.mutation) {
        // A subsequent reply can reuse the pending question and reconcile an attempted progress notice.
      } else if (outcome !== 'blocked' && outcome !== 'cancelled') {
        throw new Error('Invalid Hotfix outcome.');
      }
      if (outcome !== 'waiting') {
        delete hotfix.checkpoint;
        hotfix.outcome = outcome;
      }
      message.answer = [boundedText(answer), receipts.ticket?.url, receipts.delivery?.url].filter(Boolean).join('\n\n');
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
