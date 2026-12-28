import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { git } from './resolve-preview.ts';
import { validateContext, type SandboxContext } from './sandbox-teardown.ts';

export function activeSandbox(item: string, base = join(homedir(), 'sandboxes')): SandboxContext | undefined {
  const key = createHash('sha256').update(item).digest('hex');
  const marker = join(base, `aw-sandbox-ticket-${key}`, '.sandbox-owner.json');
  if (!existsSync(marker)) return undefined;
  return validateContext(JSON.parse(readFileSync(marker, 'utf8')));
}
export function previewDirectory(root: string, sha: string, item: string, context = activeSandbox(item)) {
  if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('Require a full commit SHA.');
  if (context && (validateContext(context).item_id !== item || !context.repositories.some(repo => repo.source === root || repo.worktree === root))) throw new Error('Sandbox does not belong to this ticket and repository.');
  const repository = context?.repositories.find(repo => repo.source === root || repo.worktree === root)?.worktree ?? root;
  const owner = mkdtempSync(join(tmpdir(), 'aw-preview-'));
  const directory = join(owner, 'checkout');
  try { git(repository, 'worktree', 'add', '--detach', directory, sha); }
  catch (error) { rmSync(owner, { recursive: true, force: true }); throw error; }
  return { owner, directory, repository, environment: context ? 'sandbox-isolated' : 'global-isolated', sandbox_context: context };
}
export async function availablePort(port = 0): Promise<number> {
  const server = createServer();
  return await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      server.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}
export type ServiceInput = { item_id: string; sha: string; command: string[]; port?: number; path?: string; timeout_ms?: number; sandbox_context?: SandboxContext };
export async function servePreview(root: string, input: ServiceInput, signal?: AbortSignal) {
  let stage = 'prepare_preview';
  let allocation: ReturnType<typeof previewDirectory> | undefined;
  let child: ChildProcess | undefined;
  let failure: Error | undefined;
  const cleanup = async () => {
    if (child?.pid) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
      try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    }
    if (allocation) {
      git(allocation.repository, 'worktree', 'remove', '--force', allocation.directory);
      rmSync(allocation.owner, { recursive: true, force: true });
    }
  };
  try {
    if (!input.command?.length || input.command.some(arg => typeof arg !== 'string')) throw new Error('Supply the documented startup command as an argument array.');
    allocation = previewDirectory(root, input.sha, input.item_id, input.sandbox_context);
    stage = 'reserve_port';
    const port = await availablePort(input.port);
    const url = new URL(input.path ?? '/', `http://127.0.0.1:${port}`);
    if (url.origin !== `http://127.0.0.1:${port}`) throw new Error('Readiness path must stay on the preview host port.');
    stage = 'start_service';
    const args = input.command.map(arg => arg.replaceAll('{port}', String(port)));
    const log = join(allocation.owner, 'service.log');
    const { openSync, closeSync } = await import('node:fs');
    const fd = openSync(log, 'a', 0o600);
    child = spawn(args[0]!, args.slice(1), { cwd: allocation.directory, detached: true, env: { ...process.env, PORT: String(port), PREVIEW_SHA: input.sha }, stdio: ['ignore', fd, fd] });
    closeSync(fd);
    child.on('error', error => { failure = error; });
    stage = 'verify_host_url';
    const deadline = Date.now() + (input.timeout_ms ?? 30_000);
    let ready = false;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Startup exited; see ${log}`);
      if (signal?.aborted) throw new Error('Preview stopped before readiness.');
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(500), redirect: 'manual' });
        ready = response.status >= 200 && response.status < 400;
        await response.body?.cancel();
      } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error(`Preview URL did not respond; see ${log}`);
    return { status: 'running' as const, url: url.href, sha: input.sha, environment: allocation.environment, directory: allocation.directory, log, sandbox_context: allocation.sandbox_context, cleanup };
  } catch (error) {
    const log = allocation && join(allocation.owner, 'service.log');
    const diagnostic = log && existsSync(log) ? readFileSync(log, 'utf8').slice(-4096) : '';
    let cleanupError: string | undefined;
    try { await cleanup(); } catch (error) { cleanupError = (error as Error).message; }
    return { status: 'failed' as const, stage, reason: (error as Error).message + (diagnostic ? `: ${diagnostic}` : ''), cleanup_error: cleanupError, sandbox_context: input.sandbox_context };
  }
}
if (import.meta.main) {
  const controller = new AbortController();
  process.once('SIGTERM', () => controller.abort());
  process.once('SIGINT', () => controller.abort());
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const result = await servePreview(process.cwd(), input, controller.signal);
  const { cleanup, ...output } = result as any;
  console.log(JSON.stringify({ ...output, ...(cleanup ? { stop: `kill -TERM ${process.pid}` } : {}) }));
  if (!cleanup) process.exitCode = 1;
  else {
    if (!controller.signal.aborted) await new Promise(resolve => controller.signal.addEventListener('abort', resolve, { once: true }));
    await cleanup();
    console.log(JSON.stringify({ status: 'stopped', sandbox_context: result.sandbox_context }));
  }
}
