import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRepository, repositoryName, sameRepository } from './resolve-version-repository.ts';

test('builds an owner-and-repository identity and compares names case-insensitively', () => {
  const repository = buildRepository('github.example', ['Acme', 'Repo']);
  assert.deepEqual(repository, { host: 'github.example', owner: 'Acme', repo: 'Repo' });
  assert.equal(repositoryName(repository), 'github.example/Acme/Repo');
  assert.equal(sameRepository('Acme/Repo', 'acme/repo'), true);
});
