import { cleanupTimeout } from '../commands/cleanup-budget.ts';
import { execFileSync } from 'node:child_process';

export function api<T>(cli: 'gh' | 'glab', host: string, endpoint: string, fields: string[] = []): T {
  return JSON.parse(execFileSync(cli, ['api', '--hostname', host, endpoint, ...fields], {
    encoding: 'utf8', timeout: cleanupTimeout(30_000), killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'],
  })) as T;
}
