# Accept or reject a proposal

Run from this file's directory with the ticket ID or native URL and the
decision (`accept` or `reject`). Include `reason` when supplied for a rejection.

```sh
node ../../../commands/explore-refusals.ts feedback <<'JSON'
{"reference":"<ticket ID or native URL>","decision":"<accept or reject>"}
JSON
```

| Decision | Result |
| --- | --- |
| Accept | Record acceptance on the ticket, remove `proposal`, and keep the ticket open. A retry uses the existing acceptance comment. |
| Reject | Close the ticket with `proposal` intact. Record the case summary, ticket link, and optional reason once under the ticket's ID in the project's refusal index. A retry can record the refusal for a ticket already closed. |

The refusal index lives in `memory/explore/index.md` in the project repository. A refusal stays closed until the user explicitly requests reopening. Report the resulting decision with the ticket link. If either operation fails partway, report the failure and follow the shared recovery rules.
