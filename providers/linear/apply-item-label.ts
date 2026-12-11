import type { Input, Run } from '../../commands/apply-item-label.ts';

type Label = { id: string; name: string; team?: { id: string } | null };

function linearApi(run: Run, query: string, variables: Record<string, unknown>) {
  const output = run('linear', ['--no-input', 'api', '--variables-json',
    JSON.stringify(variables)], query);
  const result = JSON.parse(output) as { data?: Record<string, unknown>; errors?: unknown[] };
  if (!result.data || result.errors?.length) throw new Error('Linear API returned an error.');
  return result.data;
}

export function applyItemLabel(input: Input, run: Run) {
  if (input.operation === 'remove') {
    const data = linearApi(run, 'query LabelItem($id: String!) { issue(id: $id) { identifier } }',
      { id: input.item_id });
    const issue = data.issue as { identifier?: string } | undefined;
    if (!issue?.identifier) throw new Error('Linear item identifier is unavailable.');
    run('linear', ['issue', 'update', issue.identifier, '--remove-label', input.label, '--no-input']);
    return { status: 'removed' as const, applied: true };
  }
  const query = `query FindLabel($name: String!, $itemId: String!, $after: String) {
    issue(id: $itemId) { identifier team { id } }
    issueLabels(filter: {name: {eq: $name}, isGroup: {eq: false}},
      first: 250, after: $after, includeArchived: false) {
      nodes { id name team { id } }
      pageInfo { hasNextPage endCursor }
    }
  }`;
  const matches: Label[] = [];
  let after: string | null = null;
  const seen = new Set<string>();
  let itemTeamId: string | undefined;
  let itemIdentifier: string | undefined;
  for (;;) {
    const data = linearApi(run, query, { name: input.label, itemId: input.item_id, after });
    const issue = data.issue as { identifier?: string; team?: { id?: string } } | undefined;
    const teamId = issue?.team?.id;
    const identifier = issue?.identifier;
    if (!teamId || (itemTeamId && itemTeamId !== teamId)) {
      throw new Error('Linear item team is unavailable or changed during label lookup.');
    }
    if (!identifier?.trim() || (itemIdentifier && itemIdentifier !== identifier)) {
      throw new Error('Linear item identifier is unavailable or changed during label lookup.');
    }
    itemTeamId = teamId;
    itemIdentifier = identifier;
    const page = data.issueLabels as {
      nodes?: Label[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null };
    } | undefined;
    if (!Array.isArray(page?.nodes) || !page.pageInfo) {
      throw new Error('Linear label lookup is incomplete.');
    }
    matches.push(...page.nodes.filter(label => label.name === input.label && !!label.id &&
      (!label.team || label.team.id === itemTeamId)));
    if (!page.pageInfo.hasNextPage) break;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || seen.has(cursor)) throw new Error('Linear label lookup has an invalid cursor.');
    seen.add(cursor);
    after = cursor;
  }
  if (matches.length > 1) throw new Error('Linear label lookup is ambiguous.');
  if (!matches.length) {
    const data = linearApi(run, `mutation CreateLabel($name: String!) {
      issueLabelCreate(input: {name: $name}) {
        success
        issueLabel { id name }
      }
    }`, { name: input.label });
    const created = data.issueLabelCreate as { success?: boolean; issueLabel?: Label } | undefined;
    if (!created?.success || created.issueLabel?.name !== input.label ||
        !created.issueLabel.id) {
      throw new Error('Linear label creation was not confirmed.');
    }
  }
  if (!itemIdentifier) throw new Error('Linear item identifier is unavailable.');
  run('linear', ['issue', 'update', itemIdentifier, '--add-label', input.label,
    '--no-input']);
  return { status: 'applied' as const, applied: true };
}
