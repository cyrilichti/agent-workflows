# Hotfix requests

Route requests to fix bugs or anomalies here. Use the thread to identify the
project and any question waiting for an answer.

1. Find the project using [checkout selection](checkout.md). If it is unclear,
   ask which project is affected. Name it once identified. Prepare a clean,
   dedicated Git worktree from the project's default branch, with the
   workflow tooling needed there. Reuse it for replies about the same fix.
   Ask for a missing reference if you cannot recover it from the thread.
2. Start a new correction with the project's `/hotfix`. Give it the report,
   destination and worktree. Pass the requirement to carry out planning and
   delivery without starting services or accessing a browser.
3. Relay preparation questions in the thread with the existing ticket and
   plan references when available. Resume Hotfix if it asked the question.
   For an answer to a Plan question, hand off to `/pick` with the existing
   ticket, the plan from the thread and the answer.
4. When the inputs are complete, announce the start in the thread and hand
   off to Pick. Pick and the skills it invokes run autonomously. Use the
   provided answers and treat missing input that blocks delivery as an error.
5. Relay the delivery result once as **success**, **partial**, or **error**.
   On success, explain the correction and say that a technical team member
   still needs to validate it. On partial or error, explain what remains
   or what prevented delivery. The result ends the handoff without another
   question or delivery attempt.

## In a messaging thread

Use the project entries in `CONVERSATION_HOTFIX_PROJECTS`. Read only that
setting from the bridge environment:

```sh
node --env-file=.env -p 'process.env.CONVERSATION_HOTFIX_PROJECTS ?? "[]"'
```

Select from entries whose `users` and `rooms` include the current `user_id`
and `conversation_id` returned by `read-conversation.ts`. If no entry
permits the requested project, report that it is unavailable in this thread.
Use the entry's checkout, destination reference and Git remote.

Before the first delivery side effect, call `node commands/conversation-message.ts reserve`
with JSON on stdin containing `message_ref`, `attempt`, and `answer` (the
localized error reply in case the outcome cannot be confirmed). Require
`reserved`. Before Pick, use the same command with `progress` and the
localized start notice as `answer`. Require `published` before proceeding.

Return the question or final reply as ordinary Conversation output. The
existing publisher records and posts it.
