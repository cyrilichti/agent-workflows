# Hotfix requests

Use the thread to identify the project and any pending preparation question.
Find the checkout using [project lookup](checkout.md). If the project is
unclear, ask which one is affected. Name it once identified and respect the
session's existing project write permissions.

## Call the handoffs

- **New correction.** Call the project's [Hotfix](../../hotfix/SKILL.md) with
  the report and destination. Intercept its handoff to Pick and retain the
  existing ticket. Use [Plan](../../plan/SKILL.md) for preparation before
  starting delivery.
- **Hotfix question.** Return the question in the thread. When the requester
  answers, resume Hotfix at that question.
- **Plan question.** Return the question with the ticket and plan references.
  When the requester answers, call [Pick](../../pick/SKILL.md) with the
  existing ticket, the plan from the thread and the answer. Resume at the
  pending planning step.

Pass a dedicated worktree and the constraints against starting services or
accessing a browser in the handoff context from Hotfix onward, including for
planning. Reuse the same worktree and plan for the correction. Keep ticket and
plan references in the thread for the next turn.

## Handle delivery output

Before starting Pick, post the progress notice in the thread. If the channel
cannot post it before execution or ensure a single attempt, report that
delivery is unavailable there.

Run Pick autonomously. Use the request and answers as authorization to start
the correction and as input to its planning handoff. Handle routine decisions
inside the handoff. If a downstream skill requests a decision that blocks
delivery, capture it as a blocker rather than asking the user after Pick.

Read the delivery result and relay it once as **success**, **partial**, or
**error**. On success, explain what was corrected and say a technical team
member still needs to validate it. Otherwise, state what remains or what
blocked delivery. End the handoff without another question or attempt.

These instructions apply to calls from Conversation. Follow each called
skill's own workflow for its remaining steps.
