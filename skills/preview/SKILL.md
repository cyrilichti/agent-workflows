---
name: preview
description: Open a running preview of an in-progress or in-review ticket before merge.
disable-model-invocation: true
---

# Preview

Accept an item ID or URL with `/preview <ticket>`. This workflow is on demand;
it never advances delivery, changes ticket or request state, or pushes a branch.

## Resolve

From the consuming project root, run the installed command (use `commands/`
in this repository):

```sh
node .agents/commands/resolve-preview.ts <<'JSON'
{"item":"<ticket>"}
JSON
```

On `choice_required`, ask the user to select a request or one of the exact
commit SHAs. Rerun with `request_id` or `commit` respectively. Do not select on
the user's behalf. Open drafts are accepted. Missing open links, unsupported
item status, unavailable source repositories, and failed fetches are blockers.
The resolver reads the request's verified source repository, fetches without
moving branches, and picks the descendant of local and remote refs or the sole
available commit. Uncommitted files are excluded.

## Start

Read the project's startup documentation at the selected SHA and select its
preview service, setup commands, and readiness path. Use the existing service
configuration mechanism. Do not invent a startup command. If required setup or
runtime dependencies are unavailable, report that concrete blocker.

The launcher discovers the ticket's active sandbox ownership record, or accepts
its exact `sandbox_context`. It uses that worktree as the source, otherwise the
global checkout. It conservatively treats existing checkouts as occupied and
creates a detached preview worktree. This process launcher runs the documented
service on the host from that isolated checkout, with a fresh host port; it does
not reuse a running Compose service. For services that require Docker-only
startup, report the unsupported runtime rather than returning an unrelated URL.

Run from the consuming project root, keeping the process alive in a background
terminal session. Replace the argument array with the documented command. Each
`{port}` placeholder is replaced and `PORT` is exported. Dependency installation
may be part of a documented startup script in the pinned checkout.

```sh
node .agents/commands/preview-service.ts <<'JSON'
{"item_id":"<resolved item ID>","sha":"<resolved full SHA>","command":["npm","run","dev","--","--host","127.0.0.1","--port","{port}"],"path":"/"}
JSON
```

Report a startup failure's stage and reason. On success, return `url`, `sha`,
`environment`, `directory`, and the exact `stop` command. The URL has been checked
from the host on a preview-specific port. Keep the supervisor alive until the
user invokes that stop action. It terminates the owned process group and removes
only the preview worktree. Do not call sandbox teardown for an active preview.
Existing processes, files, ticket and request state, and remote branches remain
unchanged.
