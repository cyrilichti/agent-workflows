import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRepository, repositoryName, sameRepository } from './resolve-version-repository.ts';

test('preserves subgroup paths and URL-encodes repository segments', () => {
  const repository = buildRepository('gitlab.example', ['Acme', 'subgroup', 'my repo']);
  assert.deepEqual(repository, { host: 'gitlab.example', path: 'Acme/subgroup/my repo',
    url: 'https://gitlab.example/Acme/subgroup/my%20repo' });
  assert.equal(repositoryName(repository), 'gitlab.example/Acme/subgroup/my repo');
  assert.equal(sameRepository('Acme/my repo', 'acme/my repo'), false);
});
