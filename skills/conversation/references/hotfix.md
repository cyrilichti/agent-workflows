# Hotfix requests

Use the thread to identify the project and any pending preparation question.
Find the checkout using [project lookup](checkout.md). If the project is
unclear, ask which one is affected. Name it once identified and respect the
session's existing project write permissions.

Before sending any reply in this workflow, apply the User-Facing Output
rule. Use accessible, reassuring language in questions, confirmations,
notices, and results. Explain what the requester will experience or see
change in everyday words, with enough context to understand the situation
and make a decision.

## Call the handoffs

- **New correction.** In an inference with `message_ref`, return an
  acknowledgment with `continuation: "prepare_hotfix"` before project lookup
  or calling Hotfix. Say that the request has been received and will be
  recorded, details may be needed in this thread, and the result will be
  shared there. In a direct session, send the acknowledgment before preparing
  the correction if the session supports intermediate replies.
- **Resume `prepare_hotfix`.** Use the original request to identify the project.
  Call its [Hotfix](../../hotfix/SKILL.md) with the report and destination.
  Follow its handoff to [Pick](../../pick/SKILL.md), which calls
  [Plan](../../plan/SKILL.md). Retain the ticket and plan.
- **Hotfix question.** Return the question in the thread. When the requester
  answers, resume Hotfix at that question.
- **Plan question.** Ask only for the missing information in plain language.
  When the requester answers, call [Pick](../../pick/SKILL.md) with the
  existing ticket, plan, and answer. Resume at the pending planning step.
- **Start confirmation.** Replace the technical Plan preview with the
  created ticket's link and a plain-language recap. Keep the context,
  the problem the requester is experiencing, and the expected outcome.
  Give each enough detail to confirm the request. Keep implementation
  steps, validation checks, local paths, labels, and workflow details in
  the internal plan. End with two choices, **Start** or **Modify the
  request**. Map **Start** to plan approval and **Modify the request** to
  adjusting the plan. If the requester chooses to modify it, ask what
  should change if they have not already said. Resume Pick with the same
  ticket and plan.

Pass a dedicated worktree and the constraints against starting services or
accessing a browser in the handoff context from Hotfix onward, including for
planning. Reuse the same worktree and plan for the correction. Use the
ticket link in the thread to recover its plan from the existing worktree
when resuming a later turn.

## Start Work and report the result

Once the plan is approved, intercept Pick's handoff to [Work](../../work/SKILL.md).
For `message_ref`, return a start notice with `continuation: "start_work"`
and the approved ticket, plan, and worktree references as `context`.
In a direct session, post a separate start notice when supported and proceed
with the same handoff.

**Resume `start_work`.** Load the approved plan and ticket from the saved
references. Complete any pending plan publication and call Work with that plan
and ticket. Continue from this handoff.

Run delivery autonomously after the handoff. Handle routine decisions
inside the workflow. Treat any decision that blocks delivery as a blocker
in the result.

Read the delivery result and relay it once as **success**, **partial**, or
**error**. On success, explain what was corrected and say a technical team
member still needs to validate it. Otherwise, state what remains or what
blocked delivery. End the handoff without another question or attempt.

These instructions apply to calls from Conversation. Follow each called
skill's own workflow for its remaining steps.
