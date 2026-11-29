import { classifyIdOrName, field, json, matchesExactUrl, normalize, records } from '../item-destination.ts';
import type { Candidate, MatchName, RecordValue, Run } from '../item-destination.ts';

function classify(reference: string, id: string, names: [name: string, alias: string],
  matchName: MatchName, url: string, kind: 'team' | 'project'): Candidate['match'] | undefined {
  if (!reference.includes('://')) return classifyIdOrName(reference, id, names, matchName);
  const parsed = new URL(reference);
  if (parsed.hostname !== 'linear.app') return undefined;
  if (matchesExactUrl(reference, url)) return 'native_url';
  const parts = parsed.pathname.split('/').filter(Boolean);
  const type = parts.findIndex(part => part === kind);
  const token = type >= 0 ? parts[type + 1] : undefined;
  if (token && (token === id || names.some(name => normalize(name) === normalize(token)))) {
    return 'native_url';
  }
  return undefined;
}

function linearProjectTeams(run: Run, id: string): RecordValue[] {
  const teams: RecordValue[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const result = json(run, 'linear', ['api', '--variables-json',
      JSON.stringify({ id, after }), '--no-input'],
    `query ProjectTeams($id: String!, $after: String) {
      project(id: $id) { teams(first: 50, after: $after) {
        nodes { id key name }
        pageInfo { hasNextPage endCursor }
      } }
    }`) as { data?: { project?: { teams?: { nodes?: RecordValue[];
      pageInfo?: { hasNextPage: boolean; endCursor: string | null } } } }; errors?: unknown[] };
    const page = result.data?.project?.teams;
    if (result.errors?.length || !Array.isArray(page?.nodes) || !page.pageInfo) {
      throw new Error('Linear project team list is incomplete.');
    }
    teams.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return teams;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || seen.has(cursor)) throw new Error('Linear project team pagination stopped.');
    seen.add(cursor);
    after = cursor;
  }
}

export function destinationCandidates(reference: string, run: Run, matchName: MatchName): Candidate[] {
  const teams = records(json(run, 'linear', ['team', 'list', '--limit', 'all', '--json', '--no-input']));
  const projects = records(json(run, 'linear', ['project', 'list', '--all-teams',
    '--limit', 'all', '--json', '--no-input']));
  const candidates: Candidate[] = [];
  for (const team of teams) {
    if (team.archived === true || team.archivedAt) continue;
    const id = field(team, 'id');
    const name = field(team, 'name');
    const key = field(team, 'key');
    const match = classify(reference, id, [name, key], matchName, field(team, 'url'), 'team');
    if (id && match) candidates.push({ label: `${key || name} — ${name}`,
      value: { team: id }, match, name });
  }
  for (const project of projects) {
    const status = project.status as RecordValue | string | undefined;
    const statusName = typeof status === 'string' ? status :
      status && typeof status === 'object' ? field(status, 'type') || field(status, 'name') : '';
    if (project.archived === true || project.archivedAt ||
      /^(completed|canceled|cancelled)$/i.test(statusName)) continue;
    const id = field(project, 'id');
    const name = field(project, 'name');
    const url = field(project, 'url');
    const projectPath = url ? new URL(url).pathname.split('/').filter(Boolean) : [];
    const projectIndex = projectPath.indexOf('project');
    const slug = projectIndex >= 0 ? projectPath[projectIndex + 1] || '' : '';
    const match = classify(reference, id, [name, slug], matchName, url, 'project');
    if (!id || !match) continue;
    const projectTeams = linearProjectTeams(run, id);
    for (const team of projectTeams) {
      const teamId = field(team, 'id');
      if (!teamId) continue;
      candidates.push({ label: `${field(team, 'key') || field(team, 'name')} / ${name}`,
        value: { team: teamId, project: id }, match, name });
    }
  }
  return candidates;
}
