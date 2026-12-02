import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eventMarker, historyPath, writeAtomic } from './conversation-files.ts';
import { admitMessage, messageReference } from './conversation-queue.ts';
import { readConversation } from './read-conversation.ts';

test('reads the referenced message and keeps only complete recent turns within the budget', async t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-context-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = join(root, 'queue');
  const event = {
    platform: 'chat', conversation_id: 'Room', thread_id: 'Thread',
    user_id: 'Alice', event_id: 'A3', text: 'Question "entière"\navec un saut',
  };
  const old = eventMarker('A1') + '\n' + 'Long échange '.repeat(60) + '\n';
  const recent = eventMarker('A2') + '\n\n### User\n\nBonjour\n\n### Agent\n\nRéponse\n\n';
  await admitMessage(queue, root, event);
  writeAtomic(historyPath(root, event), old + recent + eventMarker('A3') + '\nnot earlier history\n');
  writeAtomic(historyPath(root, { ...event, thread_id: 'Other' }), 'Unrelated thread');
  const reference = messageReference(event);
  const expected = { status: 'ready', text: event.text, history: recent, user_id: 'Alice', conversation_id: 'Room' };
  const budget = Buffer.byteLength(JSON.stringify(expected));
  assert.deepEqual(readConversation(queue, root, reference, budget), expected);
  assert.deepEqual(readConversation(queue, root, reference, budget - 1), { ...expected, history: '' });
  assert.deepEqual(readConversation(queue, root, reference, 10), { status: 'message_too_long' });
  assert.deepEqual(readConversation(queue, root, 'chat:Bob:A3'), { status: 'not_found' });
  assert.throws(() => readConversation(queue, root, 'chat:../Alice:A3'), /Invalid conversation identifier/);
});
