import { ProviderError } from '../errors/provider.error.ts';
import type { TaskResultEntity } from '../entities/task-result.entity.ts';
import type { CodexRunContext, CodexRunState } from '../types/provider.types.ts';
import { CodexEventService } from './codex-event.service.ts';

export class CodexCompletionService {
  private readonly events = new CodexEventService();

  complete(context: CodexRunContext, state: CodexRunState, model: string, code: number | null): TaskResultEntity {
    const analysis = this.events.analyze(state.output, {
      traceId: context.traceId, phase: context.phase, requestId: context.requestId,
      model, prompt: context.prompt, itemCompletedAt: state.itemCompletedAt,
    });
    const summary = state.output ? analysis.summary : undefined;
    if (state.failure) {
      state.failure.codexSummary = summary;
      throw state.failure;
    }
    if (code !== 0) {
      const error = new ProviderError('codex_error', 'Codex exited without success. Check login, quota and model access.');
      error.codexSummary = summary;
      throw error;
    }
    if (analysis.failure) {
      analysis.failure.codexSummary = summary;
      throw analysis.failure;
    }
    analysis.result.codexSummary = summary;
    return analysis.result;
  }
}
