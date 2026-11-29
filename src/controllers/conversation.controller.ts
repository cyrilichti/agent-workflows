import { timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { AppConfig } from '../types/app-config.types.ts';
import { JsonHttpResponseService } from '../core/services/json-http-response.service.ts';
import { HttpError } from '../core/errors/http.error.ts';
import { TaskRequestService } from '../services/task-request.service.ts';
import { ConversationInferenceService } from '../services/conversation-inference.service.ts';
import { isRecord } from '../helper.ts';

type ConversationConfig = NonNullable<AppConfig['conversation']>;
type QueueKey = { platform: string; workspace_id: string; user_id: string };
const workerPath = fileURLToPath(new URL('../../orchestration/conversation.py', import.meta.url));

function runWorker(operation: string, config: ConversationConfig, input: unknown, signal: AbortSignal, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', [workerPath, config.stateDirectory, operation], { signal, timeout }, (error, stdout) => {
      if (error) reject(new HttpError(503, 'conversation_worker_failed'));
      else resolve(stdout.trim());
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(JSON.stringify(input));
  });
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new HttpError(400, 'invalid_message_identifier');
  }
  return value;
}

export function normalizeRocketEvent(input: unknown, config: ConversationConfig) {
  const supplied = Buffer.from(isRecord(input) && typeof input.token === 'string' ? input.token : '');
  const expected = Buffer.from(config.webhookToken);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected) || !isRecord(input)) {
    throw new HttpError(401, 'unauthorized');
  }
  if (input.channel_id !== config.roomId || input.user_id === config.agentId || input.bot === true || input.isEdited === true) {
    return undefined;
  }
  if (typeof input.text !== 'string' || !input.text.trim()) return undefined;
  const text = input.text.replace(/^@agent(?:\s+|$)/i, '').trim();
  if (!text) return undefined;
  const eventId = identifier(input.message_id);
  return {
    platform: 'rocketchat',
    workspace_id: identifier(config.workspaceId),
    conversation_id: identifier(input.channel_id),
    thread_id: identifier(input.tmid ?? eventId),
    user_id: identifier(input.user_id),
    event_id: eventId,
    text,
  };
}

export class ConversationController {
  private readonly requests = new TaskRequestService();
  private readonly responses = new JsonHttpResponseService();
  private readonly request: IncomingMessage;
  private readonly response: ServerResponse;
  private readonly config: AppConfig;
  private readonly shutdown: AbortSignal;

  constructor(request: IncomingMessage, response: ServerResponse, config: AppConfig, shutdown: AbortSignal) {
    this.request = request;
    this.response = response;
    this.config = config;
    this.shutdown = shutdown;
  }

  async receive(): Promise<void> {
    const config = this.config.conversation;
    if (!config) throw new HttpError(404, 'not_found');
    const event = normalizeRocketEvent(await this.requests.parseTaskInput(this.request), config);
    if (event) {
      const result = await runWorker('admit', config, event, this.shutdown, 5000);
      if (result !== 'completed') void this.wakeFlow(config, event);
    }
    this.responses.send(this.response, 200, {});
  }

  async drain(): Promise<void> {
    const config = this.config.conversation;
    if (!config) throw new HttpError(404, 'not_found');
    const input = await this.requests.parseTaskInput(this.request);
    if (!isRecord(input)) throw new HttpError(400, 'invalid_conversation_key');
    if (Object.keys(input).length === 0) {
      const result = await runWorker('users', config, input, this.shutdown, 5000);
      const users: QueueKey[] = JSON.parse(result);
      for (const user of users) await this.wakeFlow(config, user);
      this.responses.send(this.response, 200, { recovered: users.length });
      return;
    }
    if (input.platform !== 'rocketchat' || input.workspace_id !== config.workspaceId) {
      throw new HttpError(400, 'invalid_conversation_key');
    }
    const key = { platform: input.platform, workspace_id: input.workspace_id, user_id: identifier(input.user_id) };
    const { host, port, token } = this.config.http;
    const loopback = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
    const address = loopback.includes(':') ? `[${loopback}]` : loopback;
    const result = await runWorker('drain', config, {
      key,
      answerUrl: `http://${address}:${port}/conversation/answer`,
      bridgeToken: token,
      answerTimeout: Math.min(this.config.execution.timeoutMs / 1000 + 5, 3535),
      rocketUrl: config.rocketUrl,
      agentId: config.agentId,
      agentToken: config.agentToken,
    }, this.connectedSignal(), 3_540_000);
    this.responses.send(this.response, 200, { processed: Number(result) });
  }

  async answer(): Promise<void> {
    if (!this.config.conversation) throw new HttpError(404, 'not_found');
    if (!this.config.execution.enabled) throw new HttpError(503, 'inference_disabled');
    const input = await this.requests.parseTaskInput(this.request);
    if (!isRecord(input) || typeof input.history !== 'string' || typeof input.text !== 'string' || !input.text.trim()) {
      throw new HttpError(400, 'invalid_conversation_prompt');
    }
    const signal = AbortSignal.any([this.connectedSignal(), AbortSignal.timeout(this.config.execution.timeoutMs)]);
    const service = new ConversationInferenceService(this.config.providerOptions);
    this.responses.send(this.response, 200, { text: await service.answer(input.history, input.text, signal) });
  }

  private connectedSignal(): AbortSignal {
    const disconnected = new AbortController();
    this.response.once('close', () => disconnected.abort());
    if (this.response.destroyed) disconnected.abort();
    return AbortSignal.any([this.shutdown, disconnected.signal]);
  }

  private async wakeFlow(config: ConversationConfig, event: QueueKey): Promise<void> {
    try {
      const response = await fetch(config.kestraWebhook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event),
        signal: AbortSignal.any([this.shutdown, AbortSignal.timeout(5000)]),
      });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // The scheduled trigger will pick up the durable event.
    }
    console.warn('Conversation flow wake-up failed; event remains on disk.');
  }
}
