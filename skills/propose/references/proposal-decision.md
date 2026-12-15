# List proposals or apply a decision

Run the commands below from this file's directory.

## List open proposals

Use this procedure for `$propose` and when a decision does not name
a ticket ID or native URL. Resolve the project's tracker destination using the
explicit reference when supplied.

```sh
node ../../../commands/resolve-item-destination.ts <<'JSON'
{"reference":"<explicit destination or current project name>"}
JSON
```

On `ambiguous`, use `../../../templates/select-option.md` with the returned
destination candidates. On `needs_reference` or `not_found`, ask for the tracker
project or list, then repeat destination resolution. On failure, report `stage`
and `reason` and stop.

```sh
node ../../../commands/search-items.ts <<'JSON'
{"destination":<resolved destination JSON>,"label":"proposal","open_only":true}
JSON
```

Report a lookup failure before applying any decision. If the result has no open
proposals, say so. For a list request, show the proposal titles and links and
stop.

When a decision was supplied, use a unique title match if the user named the
proposal. Otherwise, present the open proposals with
`../../../templates/select-option.md`, using the title and link as the label
and `item_id` as the value. If a partial title matches several, offer those
matches. Wait for the user to select one before applying the decision. Reuse an
unambiguous selection from an earlier list in the same conversation.

## Apply a decision

Use the selected ID or a supplied ID or native URL. If the decision is missing,
ask whether to accept or reject the selected proposal. Include `reason` when
supplied for a rejection.

```sh
node ../../../commands/explore-refusals.ts feedback <<'JSON'
{"reference":"<ticket ID or native URL>","decision":"<accept or reject>"}
JSON
```

| Decision | Result |
| --- | --- |
| Accept | Record acceptance on the ticket, remove only `proposal`, preserve `agent-shaped`, and keep the ticket open. A retry uses the existing acceptance comment. |
| Reject | Close the ticket with `proposal` intact. Record the case summary, ticket link, and optional reason once under the ticket's ID in the project's refusal index. A retry can record the refusal for a ticket already closed. |

The refusal index lives in `memory/explore/index.md` in the project repository. A refusal stays closed until the user explicitly requests reopening. Report the resulting decision with the ticket link. If either operation fails partway, report the failure and follow the shared recovery rules.
