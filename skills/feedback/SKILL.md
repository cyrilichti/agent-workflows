---
name: feedback
description: Record feedback about agent workflows or turn selected feedback into an improvement ticket.
---

# Feedback

## Input

The recording invocation supplies a feedback observation and its context.
An invocation of `/feedback` or `$feedback` without arguments opens the journal.

## Branch Routing

Select one branch.

| Situation | Procedure |
| --- | --- |
| Record a supplied observation | [Record](references/record.md) |
| Browse and select journal entries | [Browse](references/browse.md) |

Read the selected procedure completely and follow it. Resolve
`memory/feedback/` from the consuming project root, even when the skill is
installed under `.agents/`.
