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
