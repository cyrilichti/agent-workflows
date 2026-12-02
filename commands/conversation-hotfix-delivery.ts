import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HotfixMutation, HotfixReceipts } from './conversation-queue.ts';
import { hotfixPlanPath } from './conversation-hotfix-worktree.ts';
import { readItem, type ItemProvider } from './read-item.ts';
import { resolveRequestForProject } from './resolve-request.ts';
import { selectNextTodo } from './work-todo-plan.ts';
import { scheduledCategory as clickupCategory } from '../providers/clickup/select-next-item.ts';
import { scheduledCategory as linearCategory } from '../providers/linear/select-next-item.ts';

type Worktree = { path: string; commands: string; provider: ItemProvider };

export function verifyMutation(mutation: unknown, receipts: HotfixReceipts, progress: boolean): HotfixMutation {
  switch (mutation) {
    case 'ticket':
      if (!receipts.ticket) return mutation;
      break;
    case 'plan-publication':
      if (receipts.ticket && receipts.plan && progress && !receipts.publishedPlan) return mutation;
      break;
    case 'delivery':
      if (receipts.ticket && receipts.plan && progress && receipts.publishedPlan && !receipts.delivery) return mutation;
      break;
  }
  throw new Error('Hotfix mutation is out of order or already recorded.');
}

export function reserveHotfixPlan(worktree: Worktree, identity: string, date = new Date().toISOString().slice(0, 10)) {
  const parent = worktree.commands.startsWith('.agents/') ? '.agents/plans' : 'plans';
  const path = `${parent}/${date}-conversation-hotfix-${identity}.plan.md`;
  mkdirSync(join(worktree.path, parent), { recursive: true, mode: 0o700 });
  if (spawnSync('git', ['-C', worktree.path, 'check-ignore', '-q', '--', path]).status !== 0) {
    throw new Error('The plan path must be ignored in the dedicated worktree.');
  }
  return path;
}

function statusName(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const status = value as { status?: unknown; name?: unknown };
  const name = status.name ?? status.status;
  return typeof name === 'string' ? name.trim() : undefined;
}

export function isReviewStatus(value: unknown): boolean {
  const name = statusName(value);
  return Boolean(name && /\b(review|revue|examen)\b/i.test(name));
}

export function isReservedHotfixStatus(provider: ItemProvider, value: unknown, expected: string) {
  const name = statusName(value);
  const category = provider === 'linear' ? linearCategory : clickupCategory;
  return Boolean(name && name.toLowerCase() === expected.trim().toLowerCase() &&
    category(name) === null && !isReviewStatus(value));
}

export function confirmActiveHotfix(worktree: Worktree, ticket: NonNullable<HotfixReceipts['ticket']>, expected: string) {
  const item = readItem(worktree.provider, ticket.id);
  if (item.id !== ticket.id || item.closed !== false ||
      !isReservedHotfixStatus(worktree.provider, item.status, expected)) {
    throw new Error('Hotfix ticket can still be selected by scheduled Work or its transition is unconfirmed.');
  }
}

export function passingHotfixInspection(
  delivery: HotfixReceipts['delivery'], requestId: unknown, head: string, findings: unknown,
) {
  if (!delivery?.request_id || requestId !== delivery.request_id || !/^[a-f0-9]{40,64}$/.test(head) ||
      !Array.isArray(findings) || !findings.every(finding =>
        finding && finding.severity === 'non-blocking' && finding.head_sha === head)) {
    throw new Error('Hotfix inspection did not pass for the exact request and head.');
  }
  return { request_id: delivery.request_id, head };
}

export function confirmHotfixReview(worktree: Worktree, receipts: HotfixReceipts, head: string) {
  const { ticket, delivery, plan } = receipts;
  if (!ticket || !delivery?.request_id || !delivery.url || !plan || !/^[a-f0-9]{40,64}$/.test(head)) {
    throw new Error('The Hotfix review is missing exact delivery references.');
  }
  const planPath = hotfixPlanPath(worktree.path, plan, worktree.commands.startsWith('.agents/'));
  const content = readFileSync(planPath, 'utf8');
  if (selectNextTodo(content).selection.status !== 'ready') throw new Error('Hotfix work is incomplete.');
  const currentHead = execFileSync('git', ['-C', worktree.path, 'rev-parse', 'HEAD'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const request = resolveRequestForProject(worktree.path, delivery.request_id, [], delivery.branch);
  const item = readItem(worktree.provider, ticket.id);
  if (head !== currentHead || request.head_sha !== head || request.state !== 'open' || request.draft !== false ||
      request.url !== delivery.url || request.body.trimEnd() !== content.trimEnd() ||
      item.id !== ticket.id || !item.request_backlinks.includes(request.url) ||
      !item.labels.includes('agent-inspected') || item.closed !== false || !isReviewStatus(item.status)) {
    throw new Error('Readiness for technical review could not be confirmed.');
  }
}
