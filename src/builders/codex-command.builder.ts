import { PROJECT_ROOT } from '../config/keys.ts';
import type { CodexProviderOptions } from '../types/provider.types.ts';

export class CodexCommandBuilder {
  build(options: CodexProviderOptions, directory = options.directory ?? PROJECT_ROOT, textOnly = false): string[] {
    const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-C', directory,
      '-c', 'approval_policy="never"'];
    if (textOnly) {
      args.push('--ignore-user-config', '--ignore-rules', '--sandbox', 'read-only',
        '-c', 'web_search="disabled"', '-c', 'mcp_servers={}');
      for (const feature of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks',
        'multi_agent', 'multi_agent_v2', 'skill_mcp_dependency_install']) {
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
