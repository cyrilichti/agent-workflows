---
name: preview
description: Open a running preview of an in-progress or in-review ticket before merge.
disable-model-invocation: true
---

# Preview

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command and skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/git-authorization.md ../../rules/user-facing-output.md
```

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |

Ask for an item ID, native URL, title, or search phrase if it is missing.
Preview runs on demand and leaves delivery state and remote branches unchanged.

## Steps

### 1. Resolve the Preview Commit

For a title or search phrase, run from this file's directory:

```sh
node ../../commands/resolve-existing-item.ts --query "<item>"
```

On `not_found`, ask for a better reference or search phrase and repeat. On
`ambiguous`, ask with [Select option](../../templates/select-option.md) using
each candidate's title, status, and destination as its label and `item_id` as
its value. On `failed`, report `stage` and `reason`, then stop.

From this file's directory, pass the supplied ID or native URL, the resolved
`item.id`, or the selected candidate's `item_id`:

```sh
node ../../commands/resolve-preview.ts <<'JSON'
{"item":"<item>"}
JSON
```

On `choice_required`, ask the user to select an open request. Rerun with the
same `item` and the selected `request_id`. On `failed`, report `stage` and
`reason`, then stop.

The resolver accepts open drafts and fetches from the request's verified
source repository. It selects the latest commit automatically, using the
published branch tip if local and remote histories diverge. Use the resolved
`item.id` and `sha` for the preview.
The pinned checkout excludes uncommitted changes.

### 2. Start the Preview

Read the project's startup documentation at the resolved SHA. Use its
documented service, setup commands, configuration, and readiness path. Report
any missing setup or runtime dependency and stop.

The launcher looks up the active sandbox by item ID. It creates a detached
preview worktree from that sandbox, or from the project checkout when there
is no active sandbox. In a Docker sandbox, the service runs through `sbx exec`
and must bind to `0.0.0.0`. The launcher uses Python 3 to supervise the service
and publishes a preview-specific port to the host. Outside Docker, the service
runs on the host.

Start from this file's directory in a background terminal session. Resolve the
launcher path there, then run it with the project root as its working
directory. Replace the example `command` and `path` with the documented values.
The launcher substitutes `{port}` and exports `PORT`.

```sh
preview_service="$PWD/../../commands/preview-service.ts"
(
  cd "<project root>" && node "$preview_service" <<'JSON'
{"item_id":"<resolved item ID>","sha":"<resolved full SHA>","command":["npm","run","dev","--","--host","0.0.0.0","--port","{port}"],"path":"/"}
JSON
)
```

### 3. Report the Result

On `failed`, report `stage` and `reason`. On `running`, return the verified
`url`, `sha`, `environment`, `directory`, and exact `stop` command.

Keep the supervisor alive until the user invokes the returned stop command.
It removes the preview's process group, port mapping, and worktree. Leave the
sandbox and its existing services running.
