import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinationCandidates } from './resolve-item-destination.ts';
import { destinationNameMatcher } from '../item-destination.ts';

test('matches a native Linear team URL against the team key', () => {
  const candidates = destinationCandidates('https://linear.app/acme/team/OPS', (program, args) => {
    assert.equal(program, 'linear');
    if (args[0] === 'team') return '[{"id":"team","name":"Operations","key":"OPS"}]';
    assert.equal(args[0], 'project');
    return '[]';
  }, destinationNameMatcher('ops'));
  assert.deepEqual(candidates, [{ label: 'OPS — Operations', value: { team: 'team' },
    name: 'Operations', match: 'native_url' }]);
});
