---
name: sandbox
description: Prepare or tear down an isolated environment for an item.
disable-model-invocation: true
---

# Sandbox

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command and skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/git-authorization.md ../../rules/user-facing-output.md ../../goals/sandbox.md
```

## Input

| Input | Description |
| --- | --- |
| `item` | Item ID, native URL, title, or search phrase for preparation. |
| `sandbox_context` | Context returned by preparation, required for teardown. |
| `copy_local_changes` | Optional boolean for preparation. Defaults to true; set false to omit tracked edits and untracked non-ignored files while retaining ignored local configuration. |
| `disk_size` | Optional positive integer in GB for the Docker data disk when preparing a sandbox. Defaults to 10. |

When teardown is explicitly requested without `sandbox_context`, ask for the
returned context. Otherwise, when neither `sandbox_context` nor `item` is
supplied, ask for an item ID, native URL, title, or search phrase.

## Branch Routing

Select exactly one branch:

| Situation | Procedure |
| --- | --- |
| Caller supplies `sandbox_context` | [Teardown](references/teardown.md) |
| Otherwise, caller supplies `item` for preparation | [Prepare](references/create.md) |

Read the selected procedure completely and follow it.
