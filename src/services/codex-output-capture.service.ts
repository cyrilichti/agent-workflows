import type { ChildProcess } from 'node:child_process';
import { ProviderError } from '../errors/provider.error.ts';
import { MAX_CODEX_OUTPUT_BYTES } from '../config/keys.ts';
import type { CodexRunState } from '../types/provider.types.ts';
import { CodexEventService } from './codex-event.service.ts';
import { ProcessGroupService } from '../core/services/process-group.service.ts';
import { JsonService } from '../core/services/json.service.ts';
import { isRecord } from '../helper.ts';

export class CodexOutputCaptureService {
  private readonly events = new CodexEventService();
  private readonly termination = new ProcessGroupService();
  private readonly json = new JsonService();

  append(child: ChildProcess, state: CodexRunState, chunk: string, responseOnly = false): void {
    state.output += chunk;
    state.outputBytes += Buffer.byteLength(chunk);
    state.pendingLine += chunk;
    let newline = state.pendingLine.indexOf('\n');
    while (newline !== -1) {
      this.recordItemCompletion(state, state.pendingLine.slice(0, newline), responseOnly, child);
      state.pendingLine = state.pendingLine.slice(newline + 1);
      newline = state.pendingLine.indexOf('\n');
    }
    if (state.outputBytes > MAX_CODEX_OUTPUT_BYTES) {
      state.failure = new ProviderError('output_limit', 'Codex output exceeded the local limit.');
      this.termination.terminate(child);
    }
  }

  recordItemCompletion(state: CodexRunState, line: string, responseOnly = false, child?: ChildProcess): void {
    if (responseOnly && !state.failure) {
      const event = this.json.parseOrNull(line);
      if (isRecord(event) && typeof event.type === 'string' && event.type.startsWith('item.') && isRecord(event.item) &&
          !['agent_message', 'reasoning', 'plan'].includes(String(event.item.type))) {
        state.failure = new ProviderError('invalid_output', 'Conversation skill produced a non-text action.');
        if (child) this.termination.terminate(child);
      }
    }
    if (this.events.isItemCompletion(line)) state.itemCompletedAt.push(new Date().toISOString());
  }
}
