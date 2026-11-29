import * as github from '../providers/github/publish-inspection-review.ts';
import * as gitlab from '../providers/gitlab/publish-inspection-review.ts';
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { reconcileInspectionPublication } from './reconcile-inspection-publication.ts';
import type { Finding } from './reconcile-inspection-publication.ts';
import { resolveRequestForProject } from './resolve-request.ts';

export type Input = {
  request_id: number;
  branch: string;
  head_sha: string;
  comparison: { base_sha: string; start_sha?: string; head_sha: string };
  review_activity: unknown;
  anchors: Record<string, { old_lines: number[]; new_lines: number[] }>;
  findings: Finding[];
  request_url: string;
};

export type ReviewPost = (program: 'gh' | 'glab', host: string, path: string,
  payload: Record<string, unknown>) => Record<string, unknown>;

const adapters = [github, gitlab];

function publishFindings(input: Input, unseen: Finding[], post?: ReviewPost): string[] {
  const url = new URL(input.request_url);
  for (const adapter of adapters) {
    const destination = adapter.reviewDestination(url, input.request_id);
    if (destination) return adapter.publishReview(destination, input, unseen, post);
  }
  throw new Error('Invalid exact request URL.');
}

export function publishInspectionReview(root: string, input: Input,
  post: ReviewPost | undefined = undefined,
  read = resolveRequestForProject) {
  if (!Number.isInteger(input.request_id) || !input.branch || !input.head_sha ||
      input.comparison.head_sha !== input.head_sha) {
    throw new Error('Complete frozen request identity is required.');
  }
  const current = read(root, input.request_id, [], input.branch, 'delivery_state');
  if (current.state !== 'open' || current.draft || current.head_sha !== input.head_sha ||
      current.url !== input.request_url) {
    return { status: 'stale' as const, published: [] as string[] };
  }
  const unseen = reconcileInspectionPublication(input.head_sha, input.findings,
    input.review_activity);
  for (const finding of unseen) {
    if (!finding.anchor) continue;
    const allowed = input.anchors[finding.anchor.path];
    const lines = finding.anchor.side === 'LEFT' ? allowed?.old_lines : allowed?.new_lines;
    if (!lines?.includes(finding.anchor.line)) {
      throw new Error(`Finding ${finding.id} has no valid local diff anchor.`);
    }
  }
  if (!unseen.length) {
    return { status: 'succeeded' as const, published: [] as string[],
      delivery_state: current };
  }
  const published = publishFindings(input, unseen, post);
  const observed = read(root, input.request_id, [], input.branch, 'delivery_state');
  if (observed.head_sha !== input.head_sha) {
    return { status: 'stale' as const, published };
  }
  return { status: 'succeeded' as const, published, delivery_state: observed };
}

if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    const input = JSON.parse(readFileSync(0, 'utf8')) as Input;
    process.stdout.write(`${JSON.stringify(publishInspectionReview(root, input))}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed',
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
