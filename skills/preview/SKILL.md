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

On `failed`, report `stage` and `reason`, then stop. On `resolved`, pass
`item.id` and `sha` to the launch command.

### 2. Start the Preview

Read the project's startup documentation at the resolved SHA. Use its
documented service, setup commands, configuration, and readiness path. Report
any missing setup or runtime dependency and stop.

Use a service command that binds to `0.0.0.0` when running in a Docker
sandbox.

Start from this file's directory in a background terminal session. Resolve the
launcher path there, then run it with the project root as its working
directory. Set `command` to the project's documented startup executable
followed by its arguments, and set `path` to the documented readiness path.
Use `{port}` in a port argument or use the project's configuration for reading
`PORT` from the environment.

```sh
preview_command="$PWD/../../commands/start-preview.ts"
(
  cd "<project root>" && node "$preview_command" <<'JSON'
{"item_id":"<resolved item ID>","sha":"<resolved full SHA>","command":["<startup executable>","<arguments as separate entries>"],"path":"<readiness path>"}
JSON
)
```

### 3. Report the Result

On `failed`, report `stage` and `reason`. On `running`, return the verified
`url`, `sha`, `environment`, `directory`, and exact `stop` command.

Keep the supervisor alive until the user invokes the returned stop command.
Leave the sandbox and its existing services running.
