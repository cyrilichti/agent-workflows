import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './test-support/work-item-fixture.ts';

test('GitHub returns the exact created draft request URL', () => {
  const f = fixture('clickup', 'github');
  try {
    const created = f.run('create-request.ts', {
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    });
    assert.equal(created.status, 0, created.stdout);
    const request = JSON.parse(created.stdout).request;
    assert.equal(request.url, 'https://github.com/acme/repo/pull/7');
    assert.equal(request.draft, true);
  } finally {
    f.cleanup();
  }
});

test('request creation reports a missing version provider without loading an undefined adapter', () => {
  const f = fixture('linear', 'github');
  try {
    writeFileSync(join(f.root, 'agent-workflows.yaml'),
      'mcp:\n  version:\n    provider: github\n');
    const result = f.run('create-request.ts', {
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan',
    });
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'create_request');
    assert.match(output.reason, /Configure version\.provider as github or gitlab/);
    assert.deepEqual(f.calls(), []);
  } finally {
    f.cleanup();
  }
});

test('request read failure preserves the created URL for recovery', () => {
  const f = fixture('clickup', 'github');
  try {
    const result = f.run('create-request.ts', {
      push_remote_url: 'https://github.com/acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    }, { TEST_OBSERVE_FAILURE: '1' });
    assert.equal(result.status, 1);
    const output = JSON.parse(result.stdout);
    assert.equal(output.stage, 'create_request');
    assert.equal(output.created_url, 'https://github.com/acme/repo/pull/7');
    assert.equal(output.request_id, 7);
  } finally {
    f.cleanup();
  }
});

test('GitLab returns the exact created request URL', () => {
  const f = fixture('linear', 'gitlab');
  try {
    const created = f.run('create-request.ts', {
      push_remote_url: 'git@gitlab.example:acme/repo.git',
      source_branch: 'fix/plan', target_branch: 'main', plan_name: 'Plan', item_id: 'ITEM-1',
    });
    assert.equal(created.status, 0, created.stdout);
    const request = JSON.parse(created.stdout).request;
    assert.equal(request.url, 'https://gitlab.example/acme/repo/-/merge_requests/8');
  } finally {
    f.cleanup();
  }
});
