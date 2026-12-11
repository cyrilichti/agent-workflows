# Apply feedback

Run `node <commands>/explore-refusals.ts feedback` with JSON on stdin containing `reference` (ticket ID or native URL), `decision` (`accept` or `reject`), and the reason if supplied for a rejection. `<commands>` is the installed commands directory adjacent to `skills/`.

| Decision | Result |
| --- | --- |
| Accept | Record acceptance on the ticket, remove `proposal`, and keep the ticket open. A retry uses the existing acceptance comment. |
| Reject | Close the ticket with `proposal` intact. Record the case summary, ticket link, and optional reason once under the ticket's ID in the project's refusal index. A retry can record the refusal for a ticket already closed. |

The refusal index lives under `agent-workflows/explore/refusals` in the repository's common Git directory, shared by its worktrees. A refusal stays closed until the user explicitly requests reopening. Report the resulting decision with the ticket link. If either operation fails partway, report the failure and follow the shared recovery rules.
