---
name: work
description: Take a ticket and execute its approved plan.
disable-model-invocation: true
---

# Work

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command and skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/git-authorization.md ../../rules/skill-activation.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../rules/command-failure-recovery.md ../../rules/change-design.md ../../rules/sandbox-context.md ../../goals/work.md ../../templates/delivery-context.md
```

## Input

| Entry | Input |
| --- | --- |
| `/pick` | `plan`: approved plan; `item`: complete official item context |
| `/ready` or `/inspect` | `delivery-context`: conforming Delivery Context with `branch` and `request` |
| Standalone | `item`: item ID, native URL, title, or search phrase; optional `sandbox_context` from `/sandbox` |

For an optional `conversation_hotfix` from Pick or a resumed delivery,
require its confirmed progress notice and use its dedicated worktree and
verified remote. Preserve its validation constraints on corrective work.

When a required caller handoff input is missing or incomplete, stop before
routing. For standalone execution, reuse the item identified in the request
or conversation. Ask for an item reference when none is available.

## Branch Routing

Select exactly one branch:

| Situation | Procedure |
| --- | --- |
| Caller supplies `plan` and `item` | [Execute](references/execute.md) with `work_mode: new` |
| Caller supplies `delivery-context` | [Execute](references/execute.md) with `work_mode: resumed` |
| Standalone | [Prepare standalone context](references/standalone.md) |

Both procedures create or preserve a Delivery Context. Read the selected
procedure completely and follow it with the corresponding inputs.
