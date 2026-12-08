import { cleanupTimeout } from '../../commands/cleanup-budget.ts';
import { execFileSync } from 'node:child_process';
import type { CleanupWindow } from '../../commands/cleanup-remote.ts';

type LinearIssue = { id: string; completedAt: string | null; state: { type: string } };
type LinearPage = {
  data?: { issues: {
    nodes: LinearIssue[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  } };
  errors?: unknown[];
};

function linearQuery<T>(query: string, variables: Record<string, string | null>): T {
  return JSON.parse(execFileSync('linear',
    ['--no-input', 'api', '--variables-json', JSON.stringify(variables)],
    { input: query, encoding: 'utf8', timeout: cleanupTimeout(30_000), killSignal: 'SIGKILL' })) as T;
}

export function itemCompletion(id: string): boolean | undefined {
  const result = linearQuery<{ data?: { issue?: { state?: { type?: string } } | null }; errors?: unknown[] }>(
    'query CleanupItemStatus($id: String!) { issue(id: $id) { state { type } } }', { id });
  if (result.errors?.length || !result.data) throw new Error('Cannot verify current Linear issue status.');
  const type = result.data.issue?.state?.type;
  return type ? type === 'completed' : undefined;
}

export function completedItems(window: CleanupWindow, within: (time: number) => boolean): string[] {
  const query = `query CleanupItems($start: DateTimeOrDuration!, $end: DateTimeOrDuration!, $after: String) {
    issues(first: 100, after: $after, filter: {
      completedAt: { gte: $start, lt: $end }, labels: { name: { eq: "agent-inspected" } }
    }) {
      nodes { id completedAt state { type } }
      pageInfo { hasNextPage endCursor }
    }
  }`;
  const seen = new Set<string>();
  const matches = new Set<string>();
  let cursor: string | null = null;
  do {
    const variables: Record<string, string | null> = { start: new Date(window.start).toISOString(),
      end: new Date(window.end).toISOString(), after: cursor };
    const result = linearQuery<LinearPage>(query, variables);
    const issues = result.data?.issues;
    if (result.errors?.length || !issues) throw new Error('Cannot list completed Linear issues.');
    for (const item of issues.nodes) {
      const time = Date.parse(item.completedAt ?? '');
      if (item.state.type === 'completed' && within(time)) matches.add(item.id);
    }
    cursor = issues.pageInfo.hasNextPage ? issues.pageInfo.endCursor : null;
    if (issues.pageInfo.hasNextPage && (!cursor || seen.has(cursor))) {
      throw new Error('Linear pagination did not advance.');
    }
    if (cursor) seen.add(cursor);
  } while (cursor);
  return [...matches];
}
