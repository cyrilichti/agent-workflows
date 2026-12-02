# Hotfix requests

Use the thread to identify the project and any pending preparation question.
Find the checkout using [project lookup](checkout.md). If the project is
unclear, ask which one is affected. Name it once identified and respect the
session's existing project write permissions.

Use clear, reassuring language throughout the thread. Translate technical
output into plain language and keep the details the requester needs to
understand what happened and what remains.

## Call the handoffs

- **New correction.** Call the project's [Hotfix](../../hotfix/SKILL.md) with
  the report and destination. Follow its handoff to [Pick](../../pick/SKILL.md),
  which calls [Plan](../../plan/SKILL.md). Retain the ticket and plan.
- **Hotfix question.** Return the question in the thread. When the requester
  answers, resume Hotfix at that question.
- **Plan question or confirmation.** Return the prompt with the ticket and plan references.
  When the requester answers, call [Pick](../../pick/SKILL.md) with the
  existing ticket, the plan from the thread and the answer. Resume at the
  pending planning step.

Pass a dedicated worktree and the constraints against starting services or
accessing a browser in the handoff context from Hotfix onward, including for
planning. Reuse the same worktree and plan for the correction. Keep ticket and
plan references in the thread for the next turn.

## Start Work and report the result

Once the plan is approved, intercept Pick's handoff to [Work](../../work/SKILL.md).
Before calling Work, post a separate reply in the same thread announcing
that work is in progress.
Wait for the notice to be posted, then pass the approved plan and ticket to
Work. If the channel cannot post the notice before execution or ensure a
single attempt, report that delivery is unavailable there.

Run delivery autonomously after the handoff. Handle routine decisions
inside the workflow. Treat any decision that blocks delivery as a blocker
in the result.

Read the delivery result and relay it once as **success**, **partial**, or
**error**. On success, explain what was corrected and say a technical team
member still needs to validate it. Otherwise, state what remains or what
blocked delivery. End the handoff without another question or attempt.

These instructions apply to calls from Conversation. Follow each called
skill's own workflow for its remaining steps.
