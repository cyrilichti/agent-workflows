import { execFileSync } from 'node:child_process';

export function postReview(program: string, headers: string[], host: string, path: string,
  payload: Record<string, unknown>, method = 'POST'): Record<string, unknown> {
  const output = execFileSync(program, [
    'api', '--hostname', host, '--method', method,
    ...headers,
    '--input', '-', path,
  ], { encoding: 'utf8', input: JSON.stringify(payload), maxBuffer: 50 * 1024 * 1024 });
  const result = JSON.parse(output) as Record<string, unknown>;
  if (!result || typeof result !== 'object') throw new Error('Review API returned no object.');
  return result;
}
