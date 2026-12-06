import { execFileSync } from 'node:child_process';

type Connection<T> = {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};
type Labels = Connection<{ name: string }>;
type Relations = Connection<{
  type: string;
  issue: { state: { type: string } | null } | null;
}>;

type Issue = {
  id: string;
  title: string;
  url: string;
  updatedAt: string;
  state?: { name?: string };
  project: { name: string } | null;
  labels: Labels;
  inverseRelations: Relations;
};

const categories: Record<string, 'waiting' | 'review'> = {
  open: 'waiting',
  backlog: 'waiting',
  todo: 'waiting',
  review: 'review',
  'in review': 'review',
};

const relationFields = `
  nodes { type issue { state { type } } }
  pageInfo { hasNextPage endCursor }
`;

const firstPageQuery = `query PlannedIssues {
  issues(filter: {labels: {name: {eq: "agent-planned"}}},
         includeArchived: false, first: 250) {
    nodes {
      id title url updatedAt
      state { name }
      project { name }
      inverseRelations(first: 10) { ${relationFields} }
      labels(first: 10) {
        nodes { name }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const remainingLabelsQuery = `query NextIssueLabels($id: String!, $after: String!) {
  issue(id: $id) {
    labels(first: 100, after: $after) {
      nodes { name }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

const remainingBlockersQuery = `query NextIssueBlockers($id: String!, $after: String!) {
  issue(id: $id) {
    inverseRelations(first: 100, after: $after) { ${relationFields} }
  }
}`;

function queryLinear<T>(query: string, variables?: Record<string, string | null>): T {
  const args = ['--no-input', 'api'];
  if (variables) {
    args.push('--variables-json', JSON.stringify(variables));
  }
  const output = execFileSync('linear', args, {
    input: query, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(output) as T;
}

function hasIncompleteBlocker(issue: Issue): boolean {
  let relations = issue.inverseRelations;
  const seen = new Set<string>();
  while (true) {
    if (relations.nodes.some(relation => relation.type === 'blocks' && relation.issue?.state?.type !== 'completed')) {
      return true;
    }
    if (!relations.pageInfo.hasNextPage) return false;

    const after = relations.pageInfo.endCursor;
    if (!after || seen.has(after)) throw new Error('Linear issue relation pagination did not advance.');
    seen.add(after);
    const page = queryLinear<{ data: { issue: { inverseRelations: Relations } } }>(remainingBlockersQuery, {
      id: issue.id,
      after,
    });
    relations = page.data.issue.inverseRelations;
  }
}

export function fetchCandidates() {
  const response = queryLinear<{ data: { issues: { nodes: Issue[] } } }>(firstPageQuery);
  return response.data.issues.nodes.map(issue => {
    let labels = issue.labels;
    const names = labels.nodes.map(label => label.name);
    const seen = new Set<string>();
    while (labels.pageInfo.hasNextPage) {
      const after = labels.pageInfo.endCursor;
      if (!after || seen.has(after)) throw new Error('Linear issue label pagination did not advance.');
      seen.add(after);
      const page = queryLinear<{ data: { issue: { labels: Labels } } }>(remainingLabelsQuery, {
        id: issue.id,
        after,
      });
      labels = page.data.issue.labels;
      names.push(...labels.nodes.map(label => label.name));
    }
    const status = issue.state?.name?.trim().toLowerCase();
    return {
      name: issue.title,
      id: issue.id,
      url: issue.url,
      list: issue.project?.name ?? null,
      category: status ? categories[status] ?? null : null,
      labels: names,
      blocked: hasIncompleteBlocker(issue),
      updatedAt: Date.parse(issue.updatedAt),
    };
  });
}
