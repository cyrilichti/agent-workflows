import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyIdOrName, destinationNameMatcher, json, matchesExactUrl, records } from './item-destination.ts';

test('unwraps destination records and ranks exact matches ahead of partial matches', () => {
  const payload = json(() => 'notice\n{"data":{"nodes":[{"id":"1"},null]}}', 'fixture', []);
  assert.deepEqual(records(payload), [{ id: '1' }]);
  const matchName = destinationNameMatcher('support atlas');
  assert.equal(classifyIdOrName('alpha', 'alpha', ['Other', ''], matchName), 'exact_id');
  assert.equal(classifyIdOrName('Supports', 'alpha', ['Other', 'Supports'], matchName), 'normalized_exact_name');
  assert.equal(classifyIdOrName('Support Atlas', 'alpha', ['QA Support–Atlas', ''], matchName), 'whole_word_name');
  assert.equal(matchesExactUrl('https://example.com/a', 'https://example.com/a/'), true);
});
