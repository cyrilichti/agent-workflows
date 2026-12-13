---
name: proposals
description: List open project proposals, accept or reject a proposal, or explore a project to create useful proposal tickets.
---

# Proposals

## Required Context

From this directory, load any of these rules that are not already active:

```sh
cat ../../rules/default-language.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../rules/command-failure-recovery.md
```

## Modes

| Situation | Inputs | Procedure |
| --- | --- | --- |
| List open proposals with `$proposals` or an explicit request to list proposals | Current project context and optional destination reference | [List proposals](references/proposal-decision.md#list-open-proposals) |
| Find useful next work with `$proposals explore` or an explicit request to explore the project for new proposals | Current project context, optional destination reference, optional `theme`, `min_tickets`, and `max_tickets` | [Explore the project](references/exploration.md) |
| Accept or reject a proposal with `$proposals accept`, `$proposals reject`, or an explicit request to decide on a proposal | Current project context, optional destination or ticket reference, decision, and optional rejection reason | [Apply a proposal decision](references/proposal-decision.md) |

Read the selected procedure completely. Exploration reports blockers in its result and runs without intermediate approval.
