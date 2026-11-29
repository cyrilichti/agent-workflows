import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Input } from '../../commands/publish-inspection-review.ts';
import type { Finding } from '../../commands/reconcile-inspection-publication.ts';
import { publishReview, reviewDestination } from './publish-inspection-review.ts';

test('publishes anchored and unanchored findings in one GitHub review', () => {
  const url = new URL('https://github.example/acme/repo/pull/7');
  const destination = reviewDestination(url, 7)!;
  assert.deepEqual(destination, { host: 'github.example', path: 'repos/acme/repo/pulls/7/reviews' });
  assert.equal(reviewDestination(url, 8), undefined);
  const input = { head_sha: 'head' } as Input;
  const findings: Finding[] = [
    { id: '1', head_sha: 'head', severity: 'blocking', body: 'inline', anchor: { path: 'a.ts', line: 3, side: 'RIGHT' } },
    { id: '2', head_sha: 'head', severity: 'non-blocking', body: 'summary' },
  ];
  assert.deepEqual(publishReview(destination, input, findings, (program, host, path, payload) => {
    assert.equal(program, 'gh');
    assert.equal(host, destination.host);
    assert.equal(path, destination.path);
    assert.deepEqual(payload, { commit_id: 'head', event: 'COMMENT', body: 'summary',
      comments: [{ body: 'inline', path: 'a.ts', line: 3, side: 'RIGHT' }] });
    return { id: 12, state: 'COMMENTED' };
  }), ['12']);
});
