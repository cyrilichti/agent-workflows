import { timingSafeEqual } from 'node:crypto';
import type { ConversationPublisher } from '../../commands/conversation-answer.ts';
import { identifier } from '../../commands/conversation-files.ts';
import type { ConversationAdapterConfig } from '../../commands/conversation-message.ts';

export function normalizeConversationEvent(input: Record<string, unknown>, config: ConversationAdapterConfig) {
  const actual = Buffer.from(typeof input.token === 'string' ? input.token : '');
  const expected = Buffer.from(config.webhookToken);
  if (!expected.length || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error('Unauthorized Rocket.Chat webhook.');
  }
  if (input.channel_id !== config.channelId || input.user_id === config.botUserId || input.bot === true || input.isEdited === true) return;
  const message = typeof input.text === 'string' ? input.text.trim() : '';
  const triggerWord = typeof input.trigger_word === 'string' ? input.trigger_word.trim() : '';
  const firstWord = message.split(/\s+/, 1)[0];
  const mention = config.botMention || (triggerWord.startsWith('@') ? triggerWord : '@agent');
  const mentioned = firstWord?.toLowerCase() === mention.toLowerCase();
  const text = mentioned ? message.slice(firstWord.length).trim() : message;
  if (!text || (!mentioned && !input.tmid)) return;
  const eventId = identifier(input.message_id);
  return {
    requiresExistingThread: !mentioned,
    event: {
      platform: 'rocketchat' as const, workspace_id: identifier(config.workspaceId),
      conversation_id: identifier(input.channel_id), thread_id: identifier(input.tmid ?? eventId),
      user_id: identifier(input.user_id), event_id: eventId, text,
    },
  };
}

export const publishConversationReply: ConversationPublisher = async (event, answer, replyId, config, attempted, fetchImpl = fetch) => {
  const url = config.providerUrl + '/api/v1/';
  const headers = { 'X-User-Id': config.botUserId, 'X-Auth-Token': config.botToken, 'Content-Type': 'application/json' };

  function verify(result: { success?: boolean; message?: { _id?: string; rid?: string; tmid?: string; u?: { _id?: string } } }) {
    const message = result.message;
    if (result.success !== true || message?._id !== replyId || message.rid !== event.conversation_id
      || message.tmid !== event.thread_id || message.u?._id !== config.botUserId) {
      throw new Error('Rocket.Chat returned a different reply identity.');
    }
  }

  if (attempted) {
    const response = await fetchImpl(url + 'chat.getMessage?msgId=' + encodeURIComponent(replyId), {
      headers, signal: AbortSignal.timeout(15_000), redirect: 'error',
    });
    if (response.ok) {
      const result = await response.json();
      if (result.success === true) {
        verify(result);
        return;
      }
    }
    if (!response.bodyUsed) await response.body?.cancel();
    if (response.status !== 400 && response.status !== 404) throw new Error('Rocket.Chat reply reconciliation unavailable.');
  }
  const response = await fetchImpl(url + 'chat.sendMessage', {
    method: 'POST', headers, signal: AbortSignal.timeout(15_000), redirect: 'error',
    body: JSON.stringify({ message: { _id: replyId, rid: event.conversation_id, tmid: event.thread_id, msg: answer } }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Rocket.Chat did not confirm the reply.');
  }
  verify(await response.json());
};
