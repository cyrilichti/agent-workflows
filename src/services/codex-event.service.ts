import { ProviderError } from '../errors/provider.error.ts';
import { TaskResultEntity } from '../entities/task-result.entity.ts';
import { CodexEventItemBuilder } from '../builders/codex-event-item.builder.ts';
import { JsonService } from '../core/services/json.service.ts';
import { CodexEventValidator } from '../validators/codex-event.validator.ts';
import { isRecord } from '../helper.ts';
import type { TokenUsage } from '../types/task.types.ts';
import type { CodexEventItem, CodexRawEvent, CodexSummary, CodexSummaryOptions } from '../types/trace.types.ts';
import type { Validator } from '../types/validator.types.ts';

export class CodexEventService {
  private readonly json = new JsonService();
  private readonly items = new CodexEventItemBuilder();
  private readonly validator: Validator<CodexRawEvent> = new CodexEventValidator();

  analyze(jsonl: string, options: CodexSummaryOptions):
    { summary: CodexSummary; result: TaskResultEntity; failure?: never } |
    { summary: CodexSummary; failure: ProviderError; result?: never } {
    const eventCounts: Record<string, number> = {};
    const items: CodexEventItem[] = [];
    let summaryUsage = null;
    let threadId = null;
    let malformedLines = 0;
    let output = '';
    let requestId;
    let usage: TokenUsage | undefined;
    let completed = false;
    let failure: ProviderError | undefined;

    for (const line of jsonl.split('\n').filter(Boolean)) {
      const event = this.json.parseOrNull(line);
      try {
        this.validator.validate(event);
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        malformedLines++;
        const raw = isRecord(event) ? event : null;
        if (raw?.type === 'turn.completed' || raw?.type === 'turn.failed' ||
            (raw?.type === 'item.completed' && isRecord(raw.item) && raw.item.type === 'agent_message')) {
          failure ??= error;
        }
        continue;
      }
      eventCounts[event.type] = (eventCounts[event.type] ?? 0) + 1;
      if (event.type === 'thread.started') threadId = event.thread_id ?? null;
      if (event.type === 'turn.completed') summaryUsage = event.usage ?? null;
      const item = this.items.build(event, options.itemCompletedAt?.[items.length]);
      if (item) items.push(item);

      // Result errors stop result interpretation, but all events still contribute to the summary.
      if (failure) continue;
      if (event.type === 'thread.started') requestId = event.thread_id;
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') output = event.item.text ?? '';
      if (event.type === 'turn.failed') {
        failure = new ProviderError('codex_error', 'Codex failed. Check authentication, model access and quota. No fallback was attempted.');
      }
      if (event.type === 'turn.completed') {
        completed = true;
        if (event.usage) {
          usage = {
            input: event.usage.input_tokens,
            cachedInput: event.usage.cached_input_tokens,
            output: event.usage.output_tokens,
          };
        }
      }
    }

    const summary: CodexSummary = {
      schemaVersion: 2,
      traceId: options.traceId,
      phase: options.phase ?? null,
      requestId: options.requestId ?? null,
      threadId,
      model: options.model,
      promptCharacters: options.prompt.length,
      jsonlBytes: Buffer.byteLength(jsonl),
      usage: summaryUsage,
      eventCounts,
      malformedLines,
      items,
      measurementNote: 'Only turn.completed.usage is a token count. Character counts are context-size indicators, not attributable billed tokens.',
    };
    if (!completed || !output) {
      failure ??= new ProviderError('invalid_output', 'Codex did not complete a text response.');
    }
    if (failure) return { summary, failure };
    return { summary, result: new TaskResultEntity({ text: output, model: options.model, requestId, usage }) };
  }

  isItemCompletion(line: string): boolean {
    const event = this.json.parseOrNull(line);
    try {
      this.validator.validate(event);
      return event.type === 'item.completed' && !!event.item;
    } catch {
      return false;
    }
  }
}
