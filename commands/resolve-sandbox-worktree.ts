import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { validateContext } from './sandbox-teardown.ts';

export function resolveSandboxWorktree(response: string, itemId: string, projectDirectory: string) {
  try {
    const bridge = JSON.parse(response);
    if (bridge?.status !== 'completed' || typeof bridge.text !== 'string') {
      return { status: 'failed', stage: 'inference', reason: bridge?.error?.message ?? 'Sandbox inference did not complete.' };
    }
    const result = JSON.parse(bridge.text);
    if (result?.status === 'failed' && typeof result.stage === 'string' && typeof result.reason === 'string') {
      return { status: 'failed', stage: result.stage, reason: result.reason };
    }
    if (result?.status !== 'prepared' || !isAbsolute(projectDirectory)) {
      throw new Error('Expected a prepared sandbox and an absolute project directory.');
    }
    const sandbox_context = validateContext(result.sandbox_context);
    if (sandbox_context.item_id !== itemId || !existsSync(sandbox_context.root)) {
      throw new Error('Sandbox does not belong to the selected item or no longer exists.');
    }
    const source = realpathSync(projectDirectory);
    const matches = sandbox_context.repositories.filter(repository => repository.source === source);
    if (matches.length !== 1) throw new Error('Expected one sandbox worktree for the selected project.');
    const { worktree } = matches[0]!;
    if (realpathSync(worktree) !== worktree || !statSync(worktree).isDirectory()) {
      throw new Error('Invalid sandbox project worktree.');
    }
    // Keep null fields intact across Kestra's template serializer.
    return { status: 'resolved', directory: worktree, sandbox_context_json: JSON.stringify(sandbox_context) };
  } catch (error) {
    return { status: 'failed', stage: 'validate', reason: error instanceof Error ? error.message : String(error) };
  }
}

if (import.meta.main) {
  const [response = '', itemId = '', directory = ''] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(resolveSandboxWorktree(response, itemId, directory)) + '\n');
}
