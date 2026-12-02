import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT_ROOT } from '../src/config/keys.ts';
import type { ConversationEvent } from './conversation-queue.ts';

export const conversationDirectory = join(PROJECT_ROOT, 'memory', 'conversations');
export const conversationQueueDirectory = join(conversationDirectory, 'queue');

export function historyPath(root: string, event: ConversationEvent) {
  return join(root, identifier(event.platform), pathKey(event.conversation_id),
    pathKey(event.thread_id), pathKey(event.user_id) + '.md');
}

export function hotfixStatePath(root: string, event: ConversationEvent) {
  return historyPath(root, event) + '.hotfix.json';
}

export function hotfixOutcomePath(root: string, event: ConversationEvent, origin: string) {
  return join(historyPath(root, event) + '.hotfix-results', pathKey(origin) + '.json');
}

export function eventMarker(eventId: string) {
  return `<!-- event:${identifier(eventId)} -->`;
}

export function hasEventMarker(history: string, eventId: string) {
  return history.split(/\r?\n/).includes(eventMarker(eventId));
}

export function readHistory(path: string) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (fileError(error, 'ENOENT')) return '';
    throw error;
  }
}

export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new Error('Invalid conversation identifier.');
  return value;
}

export function pathKey(id: string) {
  return identifier(id) + '-' + createHash('sha256').update(id).digest('hex').slice(0, 32);
}

export function fileError(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException).code === code;
}

export function syncDirectory(path: string) {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function ensureDirectory(path: string) {
  if (existsSync(path)) return;
  ensureDirectory(dirname(path));
  mkdirSync(path, { recursive: true, mode: 0o700 });
  syncDirectory(dirname(path));
}

export function writeAtomic(path: string, content: string) {
  ensureDirectory(dirname(path));
  const temporary = join(dirname(path), '.tmp-' + randomUUID());
  try {
    writeFileSync(temporary, content, { mode: 0o600, flag: 'wx', flush: true });
    renameSync(temporary, path);
    syncDirectory(dirname(path));
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function pendingFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter(file => file.isFile() && file.name.endsWith('.json'))
    .map(file => file.name);
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (fileError(error, 'ESRCH')) return false;
    if (fileError(error, 'EPERM')) return true;
    throw error;
  }
}

function readOwner(path: string) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (fileError(error, 'ENOENT')) return;
    throw error;
  }
}

export function tryLock(directory: string, name: string): (() => void) | undefined {
  const token = randomUUID();
  const temporary = join(directory, '.claim-' + token);
  const base = join(directory, '.' + name + '-owner');
  let path = base;
  writeFileSync(temporary, `${process.pid} ${token}`, { flag: 'wx', mode: 0o600 });
  try {
    while (true) {
      try {
        // Link the complete owner record atomically, so a crash cannot leave a blank lock.
        linkSync(temporary, path);
        const acquired = path;
        return () => rmSync(acquired);
      } catch (error) {
        if (!fileError(error, 'EEXIST')) throw error;
      }

      const owner = readOwner(path);
      if (owner === undefined) continue;
      const [pid, previousToken] = owner.split(' ');
      if (!pid || !/^[1-9]\d*$/.test(pid) || !previousToken || !/^[0-9a-f-]{36}$/.test(previousToken)) {
        throw new Error('Invalid conversation lock owner.');
      }
      if (isAlive(Number(pid))) return undefined;
      if (readOwner(path) !== owner) continue;
      // All contenders follow the same successor. Leaving the dead claim in place
      // prevents a delayed contender from deleting a live process's new claim.
      path = base + '-' + previousToken;
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}
