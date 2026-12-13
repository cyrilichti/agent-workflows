# Browse Feedback

Open `memory/feedback/index.md` in the project root. If the file is absent or
contains no feedback links, report that there are no feedback entries and stop.

List each indexed entry once, using its linked title and short description.
Ask the user to select one or more entries. Use a multi-select control when
available. Otherwise number the options and accept a comma-separated list of
numbers. Keep each choice mapped to its relative Markdown file.

Wait for the selection, deduplicate repeated choices, and ask again if a choice
is invalid. If the user cancels or selects nothing, end without changing the
journal. Read only the Markdown files the user selected. If an entry is no
longer available, refresh the list and ask the user to select again.

## Create the Improvement Ticket

Use the create branch of `/write` with the selected feedback as the intention.
Prepare one ticket that cites the selected journal paths and captures the
context, expected behavior, and verification when known. Carry those exact
paths through drafting and confirmation. Keep the approved ticket title
available for recovery.

If resuming an interrupted save, use a previously returned item ID when
available. Otherwise, search for the previously approved title through the
configured item provider. Read the candidate descriptions and check that the
destination and complete set of feedback paths match before reusing a ticket.
If the outcome of an earlier save remains uncertain, leave the entries in
place and report what needs to be verified before retrying.

## Retire the Selected Entries

A saved ticket ID confirms creation, including when a subsequent label
operation fails. After confirmation, remove only the selected lines from
`memory/feedback/index.md` and delete the corresponding Markdown files.
When resuming cleanup, already removed entries can be skipped. Leave the
index header and all unselected entries intact.

If the draft was abandoned or the ticket was not saved, keep the index and
entries intact. Report the created or reused ticket link when available.
