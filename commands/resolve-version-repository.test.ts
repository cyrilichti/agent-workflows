import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveVersionRepository } from './resolve-version-repository.ts';

test('resolves an SSH remote and an HTTPS subgroup for the respective providers', () => {
  assert.deepEqual(resolveVersionRepository('git@github.example:acme/repo.git', 'github'), {
    host: 'github.example', owner: 'acme', repo: 'repo',
  });
  assert.deepEqual(resolveVersionRepository('https://gitlab.example/acme/group/my%20repo.git', 'gitlab'), {
    host: 'gitlab.example', path: 'acme/group/my repo', url: 'https://gitlab.example/acme/group/my%20repo',
  });
});
