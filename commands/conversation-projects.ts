import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import { discoverLocalRepositories } from './resolve-local-project-directory.ts';

type ProjectAccess = {
  project: string;
  path: string;
  conversations: string[];
  itemDestination?: string;
  remote?: string;
};

export type ConversationProject = Omit<ProjectAccess, 'conversations'>;

export function parseProjectAccess(raw = '[]'): ProjectAccess[] {
  const access = JSON.parse(raw) as ProjectAccess[];
  if (!Array.isArray(access) || access.length > 50 || access.some(entry =>
    !entry || typeof entry.project !== 'string' || !entry.project.trim() || entry.project.length > 100 ||
    typeof entry.path !== 'string' || !isAbsolute(entry.path) ||
    !Array.isArray(entry.conversations) || entry.conversations.some(id => typeof id !== 'string' || !id.trim()) ||
    (entry.itemDestination !== undefined &&
      (typeof entry.itemDestination !== 'string' || !/^[\w-]+$/.test(entry.itemDestination))) ||
    (entry.remote !== undefined && (typeof entry.remote !== 'string' || !entry.remote.trim())))) {
    throw new Error('Invalid CONVERSATION_PROJECT_ACCESS.');
  }
  if (new Set(access.map(entry => entry.project.toLowerCase())).size !== access.length) {
    throw new Error('Conversation project names must be unique.');
  }
  return access;
}

function projectFile(root: string, file: string): boolean {
  const path = join(root, file);
  try {
    return realpathSync(path) === path && statSync(path).isFile();
  } catch {
    return false;
  }
}

export function availableProjects(access: ProjectAccess[], conversation: string): ConversationProject[] {
  return access.filter(entry => entry.conversations.includes(conversation)).flatMap(entry => {
    try {
      const [path] = discoverLocalRepositories([entry.path], false);
      if (!path || !projectFile(path, 'agent-workflows.yaml')) return [];
      const skill = 'skills/agent-workflows/SKILL.md';
      if (!projectFile(path, path === PROJECT_ROOT ? skill : '.agents/' + skill)) return [];
      return [{ project: entry.project, path,
        ...(entry.itemDestination === undefined ? {} : { itemDestination: entry.itemDestination }),
        ...(entry.remote === undefined ? {} : { remote: entry.remote }) }];
    } catch {
      return [];
    }
  });
}
