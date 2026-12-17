# Sandbox Create

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |
| `disk_size` | Optional positive integer in GB for the Docker data disk; defaults to 10. |

## Steps

Resolve the official item from this file's directory. For an ID or native URL:

```sh
node ../../../commands/resolve-existing-item.ts "<item>"
```

For a title or search phrase:

```sh
node ../../../commands/resolve-existing-item.ts --query "<item>"
```

On `not_found`, ask for a better reference or search phrase and repeat. On
`ambiguous`, ask with `../../../templates/select-option.md` using each candidate's
title, status, and destination as its label and `item_id` as its value. Rerun
the command with the selected ID as the positional `item`. On failure, report
`stage` and `reason`, then stop. Use only the final `resolved` provider and
item as official context.

Set `item_id` to the resolved official item's ID. Read the approved plan in the
resolved item's comments. Stop if no approved plan comment is available. Read
its `## Validation` checks and determine whether completing them requires the
project or its services to be running. Set `is_docker_enabled` to `true` when
execution is needed and the current project has a Docker Compose
configuration. Otherwise, set it to `false`; preparation still creates the
project worktree.

Set `dependency_directories` to `[]` when `is_docker_enabled` is `false`.
Otherwise, read the current project's README and collect the exact repository
names it lists as dependencies. From this file's directory, pass all of those
names as one JSON array in the named argument:

```sh
node ../../../commands/resolve-local-repository-dependencies.ts --repository-names '<JSON array of repository names from README>'
```

Add each returned `path` to `dependency_directories`, except the current
project or a path already added. Read the README at each newly added path and
resolve any dependency names that have not been sent to the resolver before.
Repeat until no new names remain. Skip the command when there are none. If any
name returns `not found`, `ambiguous`, or `search incomplete`, or the command
fails, report the issue and stop.

Use the supplied `disk_size` for the first attempt, or `10` if absent. Keep
track of whether the caller supplied a size.

```sh
DOCKER_SANDBOXES_DOCKER_SIZE="<disk_size>g" node ../../../commands/sandbox-create.ts <<'JSON'
{"item_id":"<resolved item ID>","project_directory":"<current project's absolute repository root>","dependency_directories":<dependency_directories>,"is_docker_enabled":<is_docker_enabled>}
JSON
```

Read the command's JSON result. If it reports `status: failed`, retry only when
all of these conditions hold:

- The caller omitted `disk_size`, and Docker is enabled.
- The result has `stage: docker` and its reason identifies a full Docker data
  disk inside the sandbox. For example, an image layer extraction fails with
  `no space left on device` while writing to Docker's containerd snapshot
  storage. A bare out-of-space message or a host disk error is insufficient.
- The creation command completed its rollback, as indicated by its Docker
  failure result without a `Rollback incomplete:` diagnostic.

For that failure, run the same command once more with `20g` and identical JSON
input, in the same invocation of this procedure.

```sh
DOCKER_SANDBOXES_DOCKER_SIZE=20g node ../../../commands/sandbox-create.ts <<'JSON'
{"item_id":"<resolved item ID>","project_directory":"<current project's absolute repository root>","dependency_directories":<dependency_directories>,"is_docker_enabled":<is_docker_enabled>}
JSON
```

Return a `prepared` or `already_active` result unchanged from either attempt.
For a failure without a retry, return the original result. If the retry
fails, retain its `stage` and any `sandbox_context` and prefix its `reason`
with `Docker data disk sizes attempted: 10 GB, 20 GB. Final failure: `.
Return the final JSON result and end this workflow.
