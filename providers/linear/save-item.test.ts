import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveItem } from './save-item.ts';

test('saves a Linear issue in its team and returns the official identifier', () => {
  const result = saveItem({ mode: 'create', title: 'Draft', body: 'Body', destination: { team: 'team' } },
    (program, args, input) => {
      assert.equal(program, 'linear');
      assert.match(input ?? '', /mutation CreateItem/);
      assert.equal(JSON.parse(args[2]!).payload.teamId, 'team');
      return '{"data":{"issueCreate":{"success":true,"issue":{"id":"uuid","identifier":"ABC-27","state":{"name":"Backlog"}}}}}';
    });
  assert.equal(result.item_id, 'uuid');
  assert.equal(result.item_reference, 'ABC-27');
  assert.equal(result.provider_status, 'Backlog');
});
