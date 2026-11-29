import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinationCandidates } from './resolve-item-destination.ts';
import { destinationNameMatcher } from '../item-destination.ts';

test('reads an exact ClickUp List URL without enumerating the workspace', () => {
  const candidates = destinationCandidates('https://app.clickup.com/123/v/li/list-1', (program, args) => {
    assert.equal(program, 'clickup-cli');
    assert.deepEqual(args, ['list', 'get', 'list-1', '--output', 'json']);
    return '{"id":"list-1","name":"Sprint"}';
  }, destinationNameMatcher(''));
  assert.deepEqual(candidates, [{ label: 'Sprint', value: 'list-1', match: 'native_url', name: 'Sprint' }]);
});
