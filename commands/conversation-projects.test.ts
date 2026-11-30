import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { availableProjects, parseProjectAccess } from './conversation-projects.ts';

test('discovers only installed Git projects explicitly granted to the room', t => {
  const root = mkdtempSync(join(tmpdir(), 'conversation-projects-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const name of ['allowed', 'other-room', 'uninstalled', 'unlisted']) {
    const path = join(root, name);
    mkdirSync(path);
    writeFileSync(join(path, '.git'), 'gitdir: /worktrees/' + name);
    if (name === 'uninstalled') continue;
    mkdirSync(join(path, '.agents/skills/agent-workflows'), { recursive: true });
    writeFileSync(join(path, '.agents/skills/agent-workflows/SKILL.md'), '# Agent Workflows');
    writeFileSync(join(path, 'agent-workflows.yaml'), '');
  }
  const access = parseProjectAccess(JSON.stringify([
    { project: 'Allowed', path: join(root, 'allowed'), conversations: ['room'] },
    { project: 'Other', path: join(root, 'other-room'), conversations: ['other'] },
    { project: 'Uninstalled', path: join(root, 'uninstalled'), conversations: ['room'] },
  ]));
  assert.deepEqual(availableProjects(access, 'room').map(item => item.project), ['Allowed']);
  assert.deepEqual(availableProjects(access, 'unknown'), []);
  assert.throws(() => parseProjectAccess('[{"project":"Example","path":"relative","conversations":[]}]'));
});
