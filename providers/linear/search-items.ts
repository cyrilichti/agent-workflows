import { execFileSync } from 'node:child_process';
import type { ItemMatch, ItemTitle } from '../../commands/search-items.ts';

export function listItemTitles(destination: { team: string; project?: string }, label?: string): ItemTitle[] {
  type Issue = { identifier: string; title: string; url: string; state: { type: string } };
  type Page = { nodes: Issue[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
  const filter = destination.project ? 'project' : 'team';
  const labelArgument = label ? ', $label: String!' : '';
  const labelFilter = label ? ', labels: {name: {eq: $label}}' : '';
  const items: ItemTitle[] = [];
  const cursors = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const variables = { id: destination.project ?? destination.team, after, ...(label ? { label } : {}) };
    const result = JSON.parse(execFileSync('linear', ['api', '--variables-json',
      JSON.stringify(variables), '--no-input'], {
      input: `query ItemTitles($id: ID!, $after: String${labelArgument}) {
        issues(filter: {${filter}: {id: {eq: $id}}${labelFilter}}, includeArchived: false, first: 100, after: $after) {
          nodes { identifier title url state { type } }
          pageInfo { hasNextPage endCursor }
        }
      }`, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    })) as { data?: { issues?: Page }; errors?: unknown[] };
    const page = result.data?.issues;
    if (result.errors?.length || !Array.isArray(page?.nodes) || !page.pageInfo) {
      throw new Error('Linear item title list is incomplete.');
    }
    items.push(...page.nodes.map(issue => ({ item_id: issue.identifier, title: issue.title,
      url: issue.url, closed: ['completed', 'canceled'].includes(issue.state.type) })));
    if (!page.pageInfo.hasNextPage) return items;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('Linear item title pagination stopped.');
    cursors.add(cursor);
    after = cursor;
  }
}

export function searchItems(query: string): ItemMatch[] {
  const result = JSON.parse(
    execFileSync('linear', ['api', '--variable', `query=${query}`, '--no-input'], {
      input: `query SearchItems($query: String!) {
  issues(filter: {title: {containsIgnoreCase: $query}},
         includeArchived: false, orderBy: updatedAt, first: 5) {
    nodes {
      id title
      state { name type }
      team { id name }
      project { id name }
    }
  }
}`,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    }),
  ) as {
    errors?: unknown[];
    data?: {
      issues?: {
        nodes: Array<{
          id: string;
          title: string;
          state?: { name: string };
          team: unknown;
          project: unknown;
        }>;
      };
    };
  };
  if (result.errors?.length || !result.data?.issues) {
    throw new Error('Linear title search failed.');
  }
  return result.data.issues.nodes.map((issue) => {
    return {
      provider_id: issue.id,
      title: issue.title,
      status: issue.state?.name ?? null,
      destination: { team: issue.team, project: issue.project },
    };
  });
}

export const noMatchesMessage = 'No item matches the title query.';

export function findMatches(phrase: string) {
  let matches = searchItems(phrase);
  if (!matches.length) {
    const formatted = phrase.replace(/(?<![\w`])\/[a-z][\w-]*/gi,
      command => `\`${command}\``);
    if (formatted !== phrase) matches = searchItems(formatted);
  }
  return matches;
}
