import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { resolveItemProvider, requireVersionProvider } from './resolve-item-provider.ts';
import { resolveItemDestination } from './resolve-item-destination.ts';
import { identifier } from './conversation-files.ts';
import type { ConversationEvent } from './conversation-queue.ts';

type Scope = Pick<ConversationEvent, 'user_id' | 'conversation_id'>;

function configEntry(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Invalid Hotfix project configuration.');
  const { id, name, path, users, rooms, destination, remote, push_url } = value as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || typeof path !== 'string' || !isAbsolute(path) ||
      typeof destination !== 'string' || !destination.trim() || typeof remote !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(remote) || typeof push_url !== 'string' || !push_url.trim() ||
      !Array.isArray(users) || !Array.isArray(rooms)) throw new Error('Invalid Hotfix project configuration.');
  return { id: identifier(id), name, path, users: users.map(identifier), rooms: rooms.map(identifier),
    destination, remote, push_url };
}

export function hotfixProjects(event: Scope, config = process.env.CONVERSATION_HOTFIX_PROJECTS) {
  if (!config) return [];
  const input: unknown = JSON.parse(config);
  if (!Array.isArray(input)) throw new Error('Expected an array of Hotfix projects.');
  const projects = input.map(configEntry);
  if (new Set(projects.map(project => project.id)).size !== projects.length) {
    throw new Error('Duplicate Hotfix project identifier.');
  }
  return projects.filter(project => project.users.includes(event.user_id) && project.rooms.includes(event.conversation_id));
}

const readGit = (path: string, args: string[]) => execFileSync('git', ['-C', path, ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function verifyHotfixProject(event: Scope, id: string, config?: string) {
  const project = hotfixProjects(event, config).find(entry => entry.id === id);
  if (!project) throw new Error('The project is unavailable for Hotfix in this conversation.');
  const path = realpathSync(project.path);
  const installed = existsSync(join(path, '.agents/skills/agent-workflows/SKILL.md'));
  const commands = installed ? '.agents/commands' : 'commands';
  const skills = installed ? '.agents/skills' : 'skills';
  if (!existsSync(join(path, skills, 'hotfix/SKILL.md')) ||
      realpathSync(readGit(path, ['rev-parse', '--show-toplevel'])) !== path ||
      readGit(path, ['remote', 'get-url', '--push', '--all', project.remote]) !== project.push_url ||
      readGit(path, ['remote', 'get-url', '--all', project.remote]) !== project.push_url) {
    throw new Error('The configured Hotfix checkout or remote could not be verified.');
  }
  const defaultRemote = spawnSync('git', ['-C', path, 'config', '--get', 'remote.pushDefault'],
    { encoding: 'utf8' }).stdout?.trim() || readGit(path, ['remote']);
  if (defaultRemote !== project.remote) throw new Error('The configured remote must be the worktree push remote.');
  const provider = resolveItemProvider(join(path, 'agent-workflows.yaml'));
  if (provider !== 'linear' && provider !== 'clickup') throw new Error('The configured Hotfix item provider is unavailable.');
  requireVersionProvider(join(path, 'agent-workflows.yaml'));
  const result = resolveItemDestination(provider, project.destination);
  if (result.status !== 'resolved' || (typeof result.destination === 'string'
    ? result.destination !== project.destination
    : (result.destination.project ?? result.destination.team) !== project.destination)) {
    throw new Error('The configured Hotfix ticket destination could not be verified.');
  }
  return { id, name: project.name, path, commands, skills, provider,
    destination_reference: project.destination, remote: project.remote };
}
