# Hotfix requests

Use the thread to identify any pending qualification question or delivery
handoff. Resume pending Hotfix, planning, and approval steps at their saved
point; do not requalify them as new requests.

For a new request or an answer to a qualification question, follow
[Qualify the Request](../../hotfix/references/qualify.md) before project lookup
or the Hotfix acknowledgment. A clarification ends this turn; its answer
resumes qualification with the original context. For a Write outcome, hand
off the request and context to Write and end this Hotfix procedure.

After an urgent defect is established, identify the project and find the
checkout using [project lookup](checkout.md). If the project is unclear, ask
which one is affected. Name it once identified and respect the session's
existing project write permissions. For `message_ref`, send the acknowledgment
below before this lookup.

Before sending any reply in this workflow, apply the User-Facing Output
rule. Use accessible, reassuring language in questions, confirmations,
notices, and results. Explain what the requester will experience or see
change in everyday words, with enough context to understand the situation
and make a decision. Turn workflow output into a useful reply. Keep skill
names, rule quotations, internal links, and local paths out of the thread.

## Call the handoffs

- **Qualified urgent defect.** In an inference with `message_ref`, return an
  acknowledgment and restate the request in your own words. Say that it will
  be recorded, details may be needed in this thread, and the result will be
  shared there. Return `continuation: "prepare_hotfix"` before project lookup
  or calling Hotfix. Carry the original report, supplied context, and
  qualification outcome in the saved `context`.
- **Resume `prepare_hotfix`.** Use the original request to identify the project.
  Call its [Hotfix](../../hotfix/SKILL.md) with the report and destination.
  When Hotfix hands off a created ticket, stop before Pick. Tell the
  requester that the ticket was created and include its link. Return
  `continuation: "announce_planning"` with the ticket and worktree references.
- **Hotfix question.** Return the question in the thread. When the requester
  answers, resume Hotfix at that question. Use the same reply about ticket
  creation when that handoff completes.
- **Resume `announce_planning`.** Tell the requester that you are preparing
  how to make the correction. Return `continuation: "plan_hotfix"` and carry
  the same references.
- **Resume `plan_hotfix`.** Call [Pick](../../pick/SKILL.md) with the existing
  ticket and Hotfix's validation level. Let Pick call
  [Plan](../../plan/SKILL.md) in the same worktree.
- **Plan question.** Ask only for the missing information in plain language.
  When the requester answers, call [Pick](../../pick/SKILL.md) with the
  existing ticket, plan, and answer. Resume at the pending planning step.
- **Start confirmation.** Replace the technical Plan preview with the
  created ticket's link and a plain-language recap. Keep the context,
  the problem the requester is experiencing, and the expected outcome.
  Give each enough detail to confirm the request. Keep implementation
  steps, validation checks, local paths, labels, and workflow details in
  the internal plan. End with a natural question asking whether the
  requester wants you to go ahead with the correction as described. Accept
  any clear agreement as plan approval. If they ask for a change, use what
  they tell you to adjust the request, or ask what they want to change if
  they have not said. Resume Pick with the same ticket and plan.

Pass a dedicated worktree and the constraints against starting services or
accessing a browser in the handoff context from Hotfix onward, including for
planning. Reuse the same worktree and plan for the correction. Use the
ticket link in the thread to recover its plan from the existing worktree
when resuming a later turn. In direct sessions, send each notice before
its handoff when intermediate replies are available. When resuming after
a question, continue from the pending step and preserve notices already
posted in the thread.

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
**error**. On success, say that the correction is complete, explain what
changed, and tell the requester that the team will check it before it is
put into effect. Otherwise, state what remains or what
blocked delivery. End the handoff without another question or attempt.

These instructions apply to calls from Conversation. Follow each called
skill's own workflow for its remaining steps.
