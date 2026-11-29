import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Input } from '../../commands/publish-inspection-review.ts';
import type { Finding } from '../../commands/reconcile-inspection-publication.ts';
import { publishReview, reviewDestination } from './publish-inspection-review.ts';

test('publishes a GitLab discussion against the selected diff version', () => {
  const url = new URL('https://gitlab.example/acme/subgroup/repo/-/merge_requests/7');
  const destination = reviewDestination(url, 7)!;
  assert.deepEqual(destination, { host: 'gitlab.example', path: 'projects/acme%2Fsubgroup%2Frepo/merge_requests/7/discussions' });
  const input = { head_sha: 'head', comparison: { base_sha: 'base', head_sha: 'head', start_sha: 'start' } } as Input;
  const finding: Finding = { id: '1', head_sha: 'head', severity: 'blocking', body: 'review',
    anchor: { path: 'a.ts', line: 3, side: 'LEFT' } };
  assert.deepEqual(publishReview(destination, input, [finding], (program, host, path, payload) => {
    assert.equal(program, 'glab');
    assert.equal(host, destination.host);
    assert.equal(path, destination.path);
    assert.deepEqual(payload, { body: 'review', position: {
      position_type: 'text', base_sha: 'base', start_sha: 'start', head_sha: 'head',
      old_path: 'a.ts', new_path: 'a.ts', old_line: 3,
    } });
    return { id: '12', notes: [{ body: 'review' }] };
  }), ['12']);
});
