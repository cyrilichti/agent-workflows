import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './test-support/work-item-fixture.ts';

test('links exact pull and merge request URLs to the configured item provider', t => {
  const examples = [
    { provider: 'clickup', kind: 'pull_request', url: 'https://github.com/acme/repo/pull/7', prefix: 'Draft PR' },
    { provider: 'linear', kind: 'merge_request', url: 'https://gitlab.example/acme/repo/-/merge_requests/8', prefix: 'Draft MR' },
  ] as const;

  for (const { provider, kind, url, prefix } of examples) {
    const f = fixture(provider, 'github');
    t.after(() => f.cleanup());
    const result = f.run('link-request-to-item.ts', {
      item_id: 'ITEM-1', request_kind: kind, request_url: url, plan_reference: 'plans/plan.md',
    });
    const comment = `${prefix}: ${url}\n\nAgent-Workflows-Plan: plans/plan.md`;
    assert.equal(result.status, 0, result.stdout);
    assert.equal(JSON.parse(result.stdout).comment, comment);
    const call = f.calls().at(-1);
    if (provider === 'linear') assert.equal(call?.input, comment);
    else assert.ok(call?.args.includes(comment));
  }
});
