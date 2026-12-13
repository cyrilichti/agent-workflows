import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { requestPushRemoteForProject } from './resolve-request.ts';

type Feedback = {
  title: string;
  summary: string;
  source: 'user' | 'agent';
  workflow?: string;
  context: string;
  problem: string;
};

type RequestInput = {
  push_remote_url: string;
  source_branch: string;
  target_branch: string;
  plan_name: string;
};

type Request = { url: string; request_id: number };
type OpenRequest = (input: RequestInput) => Request;

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

function openRequest(input: RequestInput): Request {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'create-request.ts')], {
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  const output = JSON.parse(result.stdout) as {
    status: string;
    request?: Request;
    reason?: string;
    created_url?: string;
    request_id?: number;
  };
  if (output.status === 'created' && output.request?.url) return output.request;
  if (output.created_url && output.request_id) {
    return { url: output.created_url, request_id: output.request_id };
  }
  throw new Error(output.reason ?? 'PR/MR creation could not be confirmed.');
}

function validate(feedback: Feedback): void {
  for (const key of ['title', 'summary', 'context', 'problem'] as const) {
    if (typeof feedback[key] !== 'string' || !feedback[key].trim()) {
      throw new Error(`Feedback requires ${key}.`);
    }
  }
  if (!['user', 'agent'].includes(feedback.source)) throw new Error('Invalid feedback source.');
  for (const value of [feedback.title, feedback.summary, feedback.workflow ?? '']) {
    if (typeof value !== 'string' || /[\r\n]/.test(value)) {
      throw new Error('Title, summary, and workflow must each fit on one line.');
    }
  }
}

function writeEntry(checkout: string, id: string, feedback: Feedback): string[] {
  const folder = join(checkout, 'memory', 'feedback');
  mkdirSync(folder, { recursive: true });
  const file = `${id}.md`;
  const workflow = feedback.workflow ? `\n- Workflow: ${feedback.workflow.trim()}` : '';
  const entry = [
    `# ${feedback.title.trim()}`,
    `- Source: ${feedback.source}${workflow}`,
    `## Context\n\n${feedback.context.trim()}`,
    `## Problem\n\n${feedback.problem.trim()}`,
  ].join('\n\n');
  const indexPath = join(folder, 'index.md');
  let index = '# Workflow feedback\n';
  try {
    index = readFileSync(indexPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const title = feedback.title.trim().replace(/[\\[\]]/g, '\\$&');
  writeFileSync(join(folder, file), `${entry}\n`, { flag: 'wx' });
  writeFileSync(indexPath, `${index.trimEnd()}\n\n- [${title}](${file}) — ${feedback.summary.trim()}\n`);
  return [`memory/feedback/${file}`, 'memory/feedback/index.md'];
}

export function publishFeedback(
  root: string,
  feedback: Feedback,
  sandboxDirectory = join(homedir(), 'sandboxes'),
  createRequest: OpenRequest = openRequest,
) {
  let stage = 'prepare';
  let checkout: string | undefined;
  let branch: string | undefined;
  let target: string | undefined;
  let remoteUrl: string | undefined;
  let request: Request | undefined;
  try {
    validate(feedback);
    const remote = requestPushRemoteForProject(root);
    remoteUrl = git(root, 'remote', 'get-url', '--push', remote);
    const remoteHead = git(root, 'ls-remote', '--symref', remoteUrl, 'HEAD');
    target = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(remoteHead)?.[1];
    const head = /^([a-f0-9]{40,64})\s+HEAD$/m.exec(remoteHead)?.[1];
    if (!target || !head) throw new Error('Cannot identify the remote target branch.');
    git(root, 'fetch', '--no-write-fetch-head', '--', remoteUrl, head);

    mkdirSync(sandboxDirectory, { recursive: true, mode: 0o700 });
    checkout = mkdtempSync(join(sandboxDirectory, 'aw-feedback-'));
    const id = basename(checkout);
    branch = `feedback/${id}`;
    stage = 'prepare_worktree';
    git(root, 'worktree', 'add', '--detach', checkout, head);

    stage = 'commit';
    const paths = writeEntry(checkout, id, feedback);
    git(checkout, 'add', '--', ...paths);
    git(checkout, 'commit', '-m', 'docs: record workflow feedback', '--', ...paths);

    stage = 'push';
    git(checkout, 'push', '--', remote, `HEAD:refs/heads/${branch}`);

    stage = 'create_request';
    request = createRequest({
      push_remote_url: remoteUrl,
      source_branch: branch,
      target_branch: target,
      plan_name: `Feedback: ${feedback.title.trim()}`,
    });
    if (!request.url) throw new Error('PR/MR creation could not be confirmed.');

    stage = 'cleanup';
    git(root, 'worktree', 'remove', '--', checkout);
    return { status: 'published' as const, request };
  } catch (error) {
    if (checkout && stage === 'prepare_worktree') {
      try {
        rmdirSync(checkout);
        checkout = undefined;
      } catch {
        // Keep a populated directory available for recovery.
      }
    }
    return {
      status: 'failed' as const,
      stage,
      reason: error instanceof Error ? error.message : String(error),
      worktree: checkout,
      source_branch: branch,
      target_branch: target,
      push_remote_url: remoteUrl,
      request,
    };
  }
}

if (import.meta.main) {
  const parent = dirname(import.meta.dirname);
  const root = basename(parent) === '.agents' ? dirname(parent) : parent;
  try {
    const result = publishFeedback(root, JSON.parse(readFileSync(0, 'utf8')) as Feedback);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.status === 'failed') process.exitCode = 1;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage: 'input',
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
