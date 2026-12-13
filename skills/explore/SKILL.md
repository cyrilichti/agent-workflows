---
name: explore
description: Explore a project to create useful proposal tickets, list open proposals, or accept or reject a proposal.
---

# Explore

## Required Context

From this directory, load any of these rules that are not already active:

```sh
cat ../../rules/default-language.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../rules/command-failure-recovery.md
```

## Modes

| Situation | Inputs | Procedure |
| --- | --- | --- |
| Find useful next work, including `$explore` or `$explore <theme>` | Current project context, optional destination reference, optional `theme`, `min_tickets`, and `max_tickets` | [Explore the project](references/exploration.md) |
| List open proposals with `$explore proposals`, or accept or reject one with `$explore accept` or `$explore reject` | Current project context, optional destination or ticket reference, decision and optional rejection reason when applicable | [List proposals or apply a decision](references/proposal-decision.md) |

Read the selected procedure completely. Exploration reports blockers in its result and runs without intermediate approval.
