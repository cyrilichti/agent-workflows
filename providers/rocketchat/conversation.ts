import { timingSafeEqual } from 'node:crypto';
import { identifier, type ConversationAdapterConfig } from '../../commands/conversation-config.ts';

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
  const text = triggerWord && firstWord?.toLowerCase() === triggerWord.toLowerCase()
    ? message.slice(firstWord.length).trim()
    : message;
  if (!text) return;
  const eventId = identifier(input.message_id);
  return {
    platform: 'rocketchat' as const, workspace_id: identifier(config.workspaceId),
    conversation_id: identifier(input.channel_id), thread_id: identifier(input.tmid ?? eventId),
    user_id: identifier(input.user_id), event_id: eventId, text,
  };
}
