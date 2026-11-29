---
name: inspect
description: Review a pull or merge request.
disable-model-invocation: true
---

# Inspect

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command; skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/git-authorization.md ../../rules/skill-activation.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../rules/command-failure-recovery.md ../../rules/sandbox-context.md ../../goals/inspect-complete.md ../../templates/delivery-context.md
```

---

## Input

| Entry | Input |
| --- | --- |
| `/ready` | `delivery-context` |

When a required caller handoff is missing or incomplete, stop before routing.

---

## Branch Routing

Select exactly one branch:

| Situation | Procedure |
| --- | --- |
| Caller supplies `delivery-context` | [Execute](references/execute.md) |
| No caller handoff | [Standalone](references/standalone.md) |

Read the selected procedure completely and follow it.
