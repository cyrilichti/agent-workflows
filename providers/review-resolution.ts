import type { CompletedFinding } from '../commands/work-todo-plan.ts';

export type ReviewEntry = { id: string | number; body: string };

export function findingStatus(finding: CompletedFinding) {
  const identity = `id="${finding.id}" head="${finding.head_sha}"`;
  const marker = `<!-- agent-workflows-finding ${identity} -->`;
  const receipt = `<!-- agent-workflows-resolution ${identity} -->`;
  const resolved = '**Status** — Resolved';
  return {
    matches(entry: ReviewEntry) {
      return finding.source_review === undefined
        ? entry.body?.split(/\r?\n/).includes(marker)
        : String(entry.id) === finding.source_review;
    },
    mark(body: string) {
      const newline = body.includes('\r\n') ? '\r\n' : '\n';
      const lines = body.split(newline);
      const index = lines.indexOf(marker);
      if (index < 0) throw new Error('Review entry lost its exact finding marker.');
      if (lines[index + 1] === '' && lines[index + 2] === resolved) return body;
      lines.splice(index + 1, 0, '', resolved);
      return lines.join(newline);
    },
    reply(link: string) {
      return `${receipt}\n\n[${finding.id}](${link}) — Resolved`;
    },
    hasReply(entries: ReviewEntry[]) {
      return entries.some(entry => entry.body?.startsWith(`${receipt}\n`));
    },
  };
}

export function onlyMatch<T>(entries: T[], message: string): T {
  if (entries.length !== 1) throw new Error(message);
  return entries[0]!;
}
