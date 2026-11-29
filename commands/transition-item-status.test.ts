import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './test-support/work-item-fixture.ts';

test('ClickUp transition uses native status type and stops before mutation on ambiguity', () => {
  const f = fixture('clickup', 'github');
  try {
    const input = { item_id: 'ITEM-1' };
    const result = f.run('transition-item-status.ts', input);
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.name, 'En cours');
    assert.equal(JSON.parse(result.stdout).item_reference, 'ITEM-1');
    assert.deepEqual(f.calls().at(-1)?.args,
      ['task', 'update', 'ITEM-1', '--status', 'En cours', '--output', 'json']);

    const before = f.calls().length;
    const ambiguous = f.run('transition-item-status.ts', input, { TEST_AMBIGUOUS: '1' });
    assert.equal(ambiguous.status, 1);
    assert.match(JSON.parse(ambiguous.stdout).reason, /Multiple active statuses/);
    assert.equal(f.calls().slice(before).some(call => call.args[1] === 'update'), false);
  } finally {
    f.cleanup();
  }
});

test('Linear transition selects In Progress and passes its name to the CLI', () => {
  const f = fixture('linear', 'gitlab');
  try {
    const result = f.run('transition-item-status.ts', { item_id: 'ITEM-1' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.id, 'active');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ITEM-1', '--state', 'In Progress', '--no-input']);
  } finally {
    f.cleanup();
  }
});

test('Linear transition selects the review status when requested', () => {
  const f = fixture('linear', 'gitlab');
  try {
    const result = f.run('transition-item-status.ts',
      { item_id: 'ITEM-1', target_status: 'review' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).resulting_status.category, 'review');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ITEM-1', '--state', 'In Review', '--no-input']);
  } finally {
    f.cleanup();
  }
});

test('Linear transition resolves a UUID to the CLI issue identifier', () => {
  const f = fixture('linear', 'gitlab');
  try {
    const result = f.run('transition-item-status.ts', {
      item_id: 'e1f33d9f-c75b-4570-a5a5-ea1394dc0288',
    }, { TEST_LINEAR_IDENTIFIER: 'ICY-133' });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).item_reference, 'ICY-133');
    assert.deepEqual(f.calls().find(call => call.args[1] === 'update')?.args,
      ['issue', 'update', 'ICY-133', '--state', 'In Progress', '--no-input']);
  } finally {
    f.cleanup();
  }
});
