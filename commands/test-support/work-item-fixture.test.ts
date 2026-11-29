import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './work-item-fixture.ts';

test('the work item fixture captures CLI calls for its selected provider', t => {
  const f = fixture('clickup', 'github');
  t.after(() => f.cleanup());
  assert.deepEqual(f.calls(), []);
  const result = f.run('apply-item-label.ts', { item_id: 'TASK-1', label: 'ready' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(f.calls()[0]?.program, 'clickup-cli');
});
