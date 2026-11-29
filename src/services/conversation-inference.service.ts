import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodexProviderOptions } from '../types/provider.types.ts';
import { CodexCliService } from './codex-cli.service.ts';

const skillPath = new URL('../../skills/conversation/SKILL.md', import.meta.url);
const promptLimit = 16_000;

export function conversationPrompt(skill: string, history: string, text: string): string | undefined {
  const instructions = `${skill}\n\nConversation input (JSON)\n`;
  const newMessage = JSON.stringify({ history: '', text });
  const budget = promptLimit - instructions.length - newMessage.length;
  if (budget < 0) return undefined;
  let recent = budget ? history.slice(-budget) : '';
  while (JSON.stringify(recent).length - 2 > budget) recent = recent.slice(Math.max(1, Math.floor(recent.length / 4)));
  return instructions + JSON.stringify({ history: recent, text });
}

export class ConversationInferenceService {
  private readonly options: CodexProviderOptions;

  constructor(options: CodexProviderOptions) {
    this.options = options;
  }

  async answer(history: string, text: string, signal: AbortSignal): Promise<string> {
    const skill = (await readFile(skillPath, 'utf8')).replace(/^---\n[\s\S]*?\n---\n/, '').trim();
    const prompt = conversationPrompt(skill, history, text);
    if (!prompt) return 'Ce message est trop long pour être traité en un seul échange. Peux-tu le raccourcir ?';
    const directory = await mkdtemp(join(tmpdir(), 'conversation-codex-'));
    try {
      const hostEnvironment = this.options.environment ?? process.env;
      const environment = Object.fromEntries(['PATH', 'HOME', 'CODEX_HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'OPENAI_API_KEY']
        .filter(key => hostEnvironment[key] !== undefined).map(key => [key, hostEnvironment[key]]));
      const codex = new CodexCliService({ ...this.options, environment, directory, responseOnly: true });
      const response = await codex.generate(prompt, { signal });
      return response.text.trim();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
