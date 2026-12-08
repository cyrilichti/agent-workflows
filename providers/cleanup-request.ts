import { execFileSync } from 'node:child_process';

export function api<T>(cli: 'gh' | 'glab', host: string, endpoint: string, fields: string[] = []): T {
  return JSON.parse(execFileSync(cli, ['api', '--hostname', host, endpoint, ...fields], {
    encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
  })) as T;
}
