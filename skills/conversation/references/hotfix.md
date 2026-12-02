# Hotfix requests

Route requests to fix bugs or anomalies here. A question about a bug stays on
the ordinary read-only route.

## New request or reply

Use the original request and the agent's latest relevant reply in the stored
thread to identify the project and the pending handoff. If the project is
unclear, ask which project is affected. Name the project once identified.

For a new request, hand off to the project's `/hotfix` with the report and
verified destination. Pass the dedicated worktree and the requirement to run
without starting services or accessing a browser as caller context, including
when preparing the plan. Follow the skills in the selected checkout as written.

Collect preparation questions before Pick starts delivery. If Hotfix asks
for clarification, return its question in the thread and resume Hotfix when
the requester answers. If Plan asks a question, return that question and
preserve the current ticket and plan
references in the reply. When the requester answers, hand off to `/pick`
with that ticket, the plan from the conversation, and the answer. Follow
the pending planning step with those inputs. Start at Pick for this reply.
Reuse the same worktree, plan, and ticket. If the relevant plan or question is
unavailable in history, recover its reference before continuing.

## Execute and report

Once the inputs are complete, publish a brief progress notice naming the
project before releasing the handoff to Pick. Pick and the skills it invokes
run autonomously. Pass the existing report, plan, and answers as context.
The request to apply the correction authorizes delivery with those inputs.
Resolve routine decisions within that scope. Treat a missing input that
blocks delivery as a delivery error.

Read the delivery result and relay it in the original thread in plain
language. Use the user's language for these three outcomes:

- **Success** when the delivered change is ready for human technical review.
  Say what was fixed and that someone on the technical team still needs to
  validate it.
- **Partial** when an observed result is available and the delivery is
  incomplete. Say what was completed and what remains.
- **Error** when delivery failed or its outcome could not be confirmed.
  Say what blocked it.

Waiting for a clarification happens before delivery. A delivery result ends
the handoff. Forward it once. Later messages start another delivery only
when the requester explicitly asks for a new correction.

## Conversation runtime

For a queued message, call `node commands/conversation-hotfix.ts <operation>`
from the bridge root. Pass `message_ref` and `attempt` in the JSON input for
every operation.

1. `begin` takes an `answer` for an interrupted delivery and returns the
   projects enabled for the sender and room. Match the request to those
   projects using [checkout selection](checkout.md). If none are available,
   report that Hotfix is unavailable.
2. `worktree` takes the selected `project` ID. For a follow-up, pass `origin`
   with the original request's event ID from the same thread history to reuse
   its worktree. Run the downstream skill from the returned worktree with
   the returned `destination_reference`.
3. `progress` takes the localized start notice as `answer`. Require
   `published` before autonomous delivery. If publication fails, report an
   error and stop.

Return the question or final reply as the normal Conversation output. The
existing publisher records and posts it. For direct text without a bridge
claim, use the same handoff where the current session can provide the
worktree and progress notice.
