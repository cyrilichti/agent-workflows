import { createHash } from 'node:crypto';
import { eventMarker, hasEventMarker, historyPath, readHistory, writeAtomic } from './conversation-files.ts';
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

function recordTurn(path: string, event: ConversationEvent, answer: string | null, replyIndex: number) {
  const marker = eventMarker(event.event_id);
  const previous = readHistory(path);
  const reply = answer === null ? '' : `### Agent\n\n${answer.replaceAll('<!--', '&lt;!--')}\n\n`;
  if (replyIndex > 0) {
    const replyMarker = `<!-- reply:${event.event_id}:${replyIndex} -->`;
    if (previous.split('\n').includes(replyMarker)) return;
    writeAtomic(path, `${previous}${replyMarker}\n\n${reply}`);
    return;
  }
  if (hasEventMarker(previous, event.event_id)) return;
  const question = event.text.replaceAll('<!--', '&lt;!--');
  writeAtomic(path, `${previous}${marker}\n\n### User\n\n${question}\n\n${reply}`);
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
  if (answer === null) {
    recordTurn(history, event, null, 0);
    return;
  }
  const attempted = message.attempted ?? false;
  if (!attempted) {
    message.attempted = true;
    writeAtomic(path, JSON.stringify(message));
  }

  const identity = [event.platform, event.conversation_id, event.event_id];
  if (message.replyIndex) identity.push(String(message.replyIndex));
  const replyId = 'agent' + createHash('sha256').update(identity.join('/')).digest('hex').slice(0, 32);
  await publish(event, answer, replyId, config, attempted, fetchImpl);
  recordTurn(history, event, answer, message.replyIndex ?? 0);
}
