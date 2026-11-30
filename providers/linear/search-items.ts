import { execFileSync } from 'node:child_process';
import type { ItemMatch } from '../../commands/search-items.ts';

export function searchItems(query: string, destinationId?: string): ItemMatch[] {
  const projectVariable = destinationId ? ', $projectId: ID!' : '';
  const projectFilter = destinationId ? ', project: {id: {eq: $projectId}}' : '';
  const args = ['api', '--variable', `query=${query}`, '--no-input'];
  if (destinationId) args.push('--variable', `projectId=${destinationId}`);
  const result = JSON.parse(
    execFileSync('linear', args, {
      input: `query SearchItems($query: String!${projectVariable}) {
  issues(filter: {title: {containsIgnoreCase: $query}${projectFilter}},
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
          project: { id?: string } | null;
        }>;
      };
    };
  };
  if (result.errors?.length || !result.data?.issues) {
    throw new Error('Linear title search failed.');
  }
  return result.data.issues.nodes.filter(issue => !destinationId || issue.project?.id === destinationId).map((issue) => {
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
