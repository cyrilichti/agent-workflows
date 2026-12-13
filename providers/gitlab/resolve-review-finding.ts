import type { CompletedFinding } from '../../commands/work-todo-plan.ts';
import { postReview } from '../review-api.ts';
import { findingStatus, onlyMatch } from '../review-resolution.ts';
import type { ReviewEntry } from '../review-resolution.ts';
import { repositoryFromRequest } from './update-request.ts';

type Note = ReviewEntry & { resolvable?: boolean; resolved?: boolean };
type Discussion = { id: string; notes: Note[] };

export function resolveReviewFinding(requestUrl: string, requestId: number,
  activity: { discussions: unknown[] }, finding: CompletedFinding, write = postReview): void {
  const { host, path: project } = repositoryFromRequest(requestUrl, requestId);
  const discussions = activity.discussions as Discussion[];
  const status = findingStatus(finding);
  const entries = discussions.flatMap(discussion =>
    discussion.notes.map(note => ({ discussion, note })));
  const { discussion, note } = onlyMatch(entries.filter(({ note }) => status.matches(note)),
    'Expected one original GitLab discussion note.');
  const path = `projects/${encodeURIComponent(project)}/merge_requests/${requestId}/discussions/${encodeURIComponent(discussion.id)}`;
  const headers = ['--header', 'Content-Type: application/json'];
  const resolvable = discussion.notes.filter(note => note.resolvable === true);
  if (resolvable.length) {
    if (resolvable.every(note => note.resolved === true)) return;
    const result = write('glab', headers, host, path, { resolved: true }, 'PUT');
    const notes = result.notes as Note[] | undefined;
    if (result.id !== discussion.id || !resolvable.every(previous =>
      notes?.some(current => current.id === previous.id && current.resolved === true))) {
      throw new Error('GitLab did not confirm discussion resolution.');
    }
    return;
  }
  if (finding.source_review === undefined) {
    const body = status.mark(note.body);
    if (body === note.body) return;
    const result = write('glab', headers, host, `${path}/notes/${note.id}`, { body }, 'PUT');
    if (result.id !== note.id || result.body !== body) {
      throw new Error('GitLab did not confirm the finding status.');
    }
    return;
  }
  if (status.hasReply(entries.map(({ note }) => note))) return;
  const body = status.reply(`${requestUrl}#note_${note.id}`);
  const result = write('glab', headers, host, `${path}/notes`, { body });
  if (result.body !== body) throw new Error('GitLab did not confirm the linked finding status.');
}
