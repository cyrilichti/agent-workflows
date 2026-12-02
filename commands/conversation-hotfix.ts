import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { conversationReplyId, type ConversationPublisher } from './conversation-answer.ts';
import { conversationDirectory, conversationQueueDirectory, hasEventMarker, historyPath, identifier, readHistory } from './conversation-files.ts';
import { hotfixProjects, verifyHotfixProject } from './conversation-hotfix-project.ts';
import { prepareHotfixWorktree } from './conversation-hotfix-worktree.ts';
import { conversationReplyConfig, readConversationWork } from './conversation-message.ts';
import { updateClaimedMessage } from './conversation-queue.ts';

// Outlast the inference and publication timeouts before recovery can claim the message.
const HOTFIX_CLAIM_MS = 3_720_000;

export function hotfixOrigin(eventId: string, history: string, input: unknown) {
  const origin = input == null ? eventId : identifier(input);
  if (origin !== eventId && !hasEventMarker(history, origin)) throw new Error('Hotfix origin is outside this thread.');
  return origin;
}

async function run(operation: string, input: Record<string, unknown>, provider: string) {
  const { reference, attempt, answer } = readConversationWork(input, provider);
  return await updateClaimedMessage(conversationQueueDirectory, reference, attempt, async (message, save) => {
    const { event } = message;
    if (operation === 'begin') {
      if (message.hotfix) return { status: 'skipped' };
      const projects = hotfixProjects(event).map(({ id, name, path }) => ({ id, name, path }));
      if (!projects.length) return { status: 'unavailable' };
      if (!answer?.trim()) throw new Error('The interruption reply is required.');
      message.hotfix = { interrupted: answer.trim() };
      message.claim!.expiresAt = Date.now() + HOTFIX_CLAIM_MS;
      save();
      return { status: 'started', projects };
    }
    if (!message.hotfix) return { status: 'skipped' };
    if (operation === 'worktree') {
      const project = verifyHotfixProject(event, identifier(input.project));
      const origin = hotfixOrigin(event.event_id, readHistory(historyPath(conversationDirectory, event)), input.origin);
      const identity = JSON.stringify([event.platform, event.conversation_id, event.thread_id, event.user_id, project.id, origin]);
      const path = prepareHotfixWorktree(project, join(conversationDirectory, 'worktrees'), identity);
      return { status: 'prepared', worktree: { ...project, path } };
    }
    if (operation === 'progress') {
      if (!answer?.trim() || message.hotfix.progressAttempted) return { status: 'skipped' };
      message.hotfix.progressAttempted = true;
      save();
      const adapter: { publishConversationReply: ConversationPublisher } =
        await import(new URL(`../providers/${provider}/conversation.ts`, import.meta.url).href);
      await adapter.publishConversationReply(event, answer.trim(),
        conversationReplyId(event, 'hotfix-progress'), conversationReplyConfig(), false);
      return { status: 'published' };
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
    // Provider and Git errors can contain credentials.
    process.stdout.write(JSON.stringify({ status: 'failed', reason: 'Conversation Hotfix operation failed.' }) + '\n');
    process.exitCode = 1;
  }
}
