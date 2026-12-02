import { createHash } from 'node:crypto';
import { eventMarker, hasEventMarker, historyPath, hotfixOutcomePath, hotfixStatePath, readHistory, writeAtomic } from './conversation-files.ts';
import type { ConversationEvent, QueuedMessage } from './conversation-queue.ts';

export type ReplyConfig = { providerUrl: string; botUserId: string; botToken: string };
export type ConversationPublisher = (
  event: ConversationEvent,
  answer: string,
  replyId: string,
  config: ReplyConfig,
  attempted: boolean,
  fetchImpl?: typeof fetch,
) => Promise<void>;

export function conversationReplyId(event: ConversationEvent, kind?: 'hotfix-progress') {
  const identity = [event.platform, event.conversation_id, event.event_id];
  if (kind) identity.push(kind);
  return 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
}

function recordTurn(path: string, event: ConversationEvent, answer: string) {
  const marker = eventMarker(event.event_id);
  const previous = readHistory(path);
  if (hasEventMarker(previous, event.event_id)) return;
  const question = event.text.replaceAll('<!--', '&lt;!--');
  const reply = answer.replaceAll('<!--', '&lt;!--');
  writeAtomic(path, `${previous}${marker}\n\n### User\n\n${question}\n\n### Agent\n\n${reply}\n\n`);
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
  if (message.hotfix?.entered) {
    const hotfix = message.hotfix;
    if (!hotfix.checkpoint) {
      writeAtomic(hotfixOutcomePath(config.historyDirectory, event, hotfix.origin ?? event.event_id), JSON.stringify({
        status: hotfix.outcome ?? 'interrupted', project: hotfix.project, receipts: hotfix.receipts,
        unconfirmed_write: hotfix.mutation, progress_confirmed: hotfix.progress?.published === true,
      }));
    }
    writeAtomic(hotfixStatePath(config.historyDirectory, event), JSON.stringify(hotfix.checkpoint ?? null));
  }
  const history = historyPath(config.historyDirectory, event);
  recordTurn(history, event, answer);
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  await publish(event, answer, conversationReplyId(event), config, attempted, fetchImpl);
}
