import { PROJECT_ROOT } from '../config/keys.ts';
import type { CodexProviderOptions } from '../types/provider.types.ts';

export class CodexCommandBuilder {
  build(options: CodexProviderOptions, directory = options.directory ?? PROJECT_ROOT): string[] {
    const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-C', directory,
      '-c', 'approval_policy="never"'];
    if (options.responseOnly) {
      args.push('--ignore-user-config', '--ignore-rules', '--sandbox', 'read-only',
        '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0');
      for (const feature of ['shell_tool', 'unified_exec', 'apps', 'multi_agent', 'multi_agent_v2', 'goals', 'sleep_tool', 'tool_suggest']) {
        args.push('--disable', feature);
      }
    }
    if (options.model) args.push('-m', options.model);
    if (options.workspace) {
      args.push('-c', `forced_chatgpt_workspace_id=${JSON.stringify(options.workspace)}`);
    }
    return [...args, '-'];
  }
}
