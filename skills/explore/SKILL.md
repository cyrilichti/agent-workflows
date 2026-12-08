---
name: explore
description: Explore a project for useful next work and apply feedback to proposal tickets.
disable-model-invocation: true
---

# Explore

## Required Context

From this directory, load any of these rules that are not already active:

```sh
cat ../../rules/default-language.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../rules/command-failure-recovery.md
```

Use the configured item provider through the shared commands. Resolve project-relative paths from the project root, including in an installation under `.agents/`.

## Inputs and Routing

| Situation | Inputs | Procedure |
| --- | --- | --- |
| `/explore`, `/explore <theme>`, a request to find useful next work, or a scheduled exploration | Current project context, optional destination reference, optional `theme`, `min_tickets`, and `max_tickets` | [Explore the project](references/exploration.md) |
| Accept or refuse a proposal, including `/explore accept <ticket>` or `/explore reject <ticket>` | Ticket reference, `accept` or `reject`, and optional reason for rejection | [Apply feedback](references/feedback.md) |

Read the selected procedure completely. Ask only for a missing ticket reference or decision in feedback mode. Exploration reports blockers in its result and runs without intermediate approval.
