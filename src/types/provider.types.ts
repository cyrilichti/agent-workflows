import type { ChildProcessByStdio, SpawnOptionsWithStdioTuple } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

export type SpawnProcess = (
  command: string,
  args: readonly string[],
  options: SpawnOptionsWithStdioTuple<'pipe', 'pipe', 'ignore'>,
) => ChildProcessByStdio<Writable, Readable, null>;

export type ProviderOptions = {
  model?: string | undefined; workspace?: string | undefined; executable?: string | undefined;
  environment?: NodeJS.ProcessEnv | undefined; directory?: string | undefined;
};

export type CodexProviderOptions = {
  model?: string | undefined; workspace?: string | undefined; executable?: string | undefined;
  environment?: NodeJS.ProcessEnv | undefined; directory?: string | undefined; spawnImpl?: SpawnProcess;
};

export type CodexRunContext = {
  directory: string; prompt: string; traceId?: string | undefined;
  phase?: string | undefined; requestId?: string | undefined;
  textOnly?: boolean | undefined;
};

export type CodexRunState = {
  output: string;
  outputBytes: number;
  pendingLine: string;
  itemCompletedAt: string[];
  failure?: import('../errors/provider.error.ts').ProviderError;
};
