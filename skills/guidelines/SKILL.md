---
name: guidelines
description: Record durable project conventions from user feedback, find conventions relevant to a task, or reorganize the catalog on request.
---

# Guidelines

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command and skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/skill-activation.md ../../rules/user-facing-output.md
```

## Input

| Input | Description |
| --- | --- |
| `mode` | `find`, `record`, or `curate`. Infer it from the request when clear. |
| `task_context` | Task or decision and known component or file paths for `find`, confirmed durable convention for `record`, or requested catalog scope for `curate`. |

## Branch Routing

Select exactly one branch:

| Situation | Procedure |
| --- | --- |
| Find applicable project conventions | [Find](#find) |
| Record a durable convention | [Record](references/record.md) |
| Reorganize the catalog | [Curate](references/curate.md) |

Read the selected procedure completely and follow it. Resolve
`memory/guidelines/` from the consuming project's repository root, even when
this skill is installed under `.agents/` or used from a worktree.

## Find

Open `memory/guidelines/index.md`. Match its topic conditions against
`task_context`, open only matching topic files, and apply their relevant
conventions. Continue with the existing context if nothing matches. This mode
is read-only.
