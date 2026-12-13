import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { resolveItemProvider } from './resolve-item-provider.ts';
import { readItem } from './read-item.ts';
import { resolveExistingItem } from './resolve-existing-item.ts';
import type { ItemComment, ItemProvider, WorkItem } from './read-item.ts';
import { selectNextTodo } from './work-todo-plan.ts';
import { approvedPlanMarker, readItemPlan } from './read-item-plan.ts';
import { resolveRequestForProject, type ReadFields } from './resolve-request.ts';

function extractPlanReferences(comments: ItemComment[]): string[] {
  const references: string[] = [];

  for (const comment of comments) {
    const matches = comment.body.matchAll(/^Agent-Workflows-Plan:\s*(.+)$/gm);
    for (const match of matches) {
      references.push(match[1]!.trim());
    }
  }

  return references;
}

function resolvePlanPath(root: string, reference: string): string {
  const local = relative(root, resolve(root, reference));
  if (isAbsolute(reference) || local === '..' || local.startsWith('../')) {
    throw new Error('Plan reference must be project-relative.');
  }
  return local;
}

function publishedPlan(value: string): string | undefined {
  const plan = value.startsWith(approvedPlanMarker) ? value.slice(approvedPlanMarker.length) : value;
  if (!/^# .+/m.test(plan) || !/^## Steps$/m.test(plan) || !/^\d+\. [○◐✓⊘] \S/m.test(plan)) return undefined;
  try {
    selectNextTodo(plan);
    return plan;
  } catch {
    return undefined;
  }
}

export async function prepareDeliveryContext(
  root: string,
  provider: ItemProvider,
  item: WorkItem,
  date = new Intl.DateTimeFormat('en-CA').format(new Date()),
  resolveRequest = (backlinks: string[], fields?: ReadFields):
    ReturnType<typeof resolveRequestForProject> & { plan_comments?: string[] } => {
    return resolveRequestForProject(root, undefined, backlinks, undefined, fields);
  },
  requireLinkedRequest = false,
) {
  if (item.closed !== false || !item.labels.includes('agent-planned')) {
    throw new Error(`Item ${item.identifier ?? item.id} must be open and labeled agent-planned.`);
  }
  const work_mode = item.request_backlinks.length ? 'resumed' : 'new';
  if (requireLinkedRequest && work_mode === 'new') {
    throw new Error('Item has no linked pull or merge request.');
  }
  let reference: string;
  let request: ReturnType<typeof resolveRequest> | undefined;
  if (work_mode === 'resumed') {
    const backlinkComments = item.comments.filter((comment) => {
      return /^Draft (?:PR|MR):/m.test(comment.body);
    });
    const references = extractPlanReferences(backlinkComments);
    if (!references.length) {
      throw new Error('Missing plan reference in request backlink comment.');
    }
    reference = resolvePlanPath(root, references[0]!);
    const file = join(root, reference);
    if (requireLinkedRequest) {
      readFileSync(file, 'utf8');
      request = resolveRequest(item.request_backlinks);
    } else {
      request = resolveRequest(item.request_backlinks);
      let plan = publishedPlan(request.body);
      if (!plan) {
        const withComments = resolveRequest(item.request_backlinks, 'plan_comments');
        if (withComments.head_sha !== request.head_sha) {
          throw new Error('The linked request changed while reading its plan.');
        }
        plan = publishedPlan(withComments.body) ??
          withComments.plan_comments?.map(publishedPlan).find(content => content !== undefined);
      }
      if (plan || !existsSync(file)) {
        const content = plan ?? readItemPlan(provider, item.comments);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
    }
  } else {
    const content = readItemPlan(provider, item.comments);
    const title = /^# (.+)$/m.exec(content)?.[1];
    if (!title) {
      throw new Error('Approved plan has no title.');
    }
    const slug = title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '');
    const directory = existsSync(join(root, '.agents/commands')) ? '.agents/plans' : 'plans';
    const base = `${directory}/${date}-${slug}`;
    reference = `${base}.plan.md`;
    for (let suffix = 2; existsSync(join(root, reference)); suffix++) {
      reference = `${base}-${suffix}.plan.md`;
    }
    mkdirSync(dirname(join(root, reference)), { recursive: true });
    writeFileSync(join(root, reference), content, { flag: 'wx' });
  }
  const delivery_context = {
    plan: reference,
    item,
    ...(request ? { request, branch: request.source_branch } : {}),
  };
  return { status: 'resolved', work_mode, delivery_context };
}

if (import.meta.main) {
  let stage = 'resolve_item_provider';
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
    if (provider !== 'linear' && provider !== 'clickup') {
      throw new Error('Configure item provider as linear or clickup.');
    }
    stage = 'resolve_item';
    const args = process.argv.slice(2);
    const requireLinkedRequest = args[0] === '--require-linked-request';
    const [input, query] = requireLinkedRequest ? args.slice(1) : args;
    const reference =
      input === '--query'
        ? resolveExistingItem(provider, undefined, query)
        : resolveExistingItem(provider, input);
    stage = 'read_item';
    const item = readItem(provider, reference);
    stage = 'prepare_context';
    const result = await prepareDeliveryContext(root, provider, item,
      undefined, undefined, requireLinkedRequest);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({
        status: 'failed',
        stage,
        reason: error instanceof Error ? error.message : String(error),
      })}\n`,
    );
    process.exitCode = 1;
  }
}
