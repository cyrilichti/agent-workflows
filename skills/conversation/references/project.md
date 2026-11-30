# Project lookup

Use references in the question and thread to identify the relevant Git checkout with Agent Workflows installed. Use `node <workflowRoot>/commands/resolve-local-project-directory.ts --list-clones` when you need to discover local checkouts. Check candidates for `agent-workflows.yaml` and the installed Agent Workflows skill. Ask a focused question in the thread if choosing among plausible projects would change the answer.

For project behavior, read the relevant files in the selected checkout. For current state, check the source even if the thread mentions an earlier state.

- **Tickets** — Read `item.provider` in the selected project's `agent-workflows.yaml`. Prefer the project's existing read command, such as `resolve-existing-item.ts` with an ID, URL, or `--query`. Use `clickup-cli` or Linear CLI (`linear`) when no read command covers the operation.
- **Repositories, branches, Git status, and PRs/MRs** — Use local Git for the checkout's state. For remote information, read `version.provider` and use a compatible read command, such as `resolve-request.ts` for an open request. Use `gh` or `glab` when no read command covers the operation.

Use the selected checkout's installed commands under `.agents/commands/`, or `commands/` in the Agent Workflows source checkout. Limit lookups to read-only operations and sources permitted for the conversation. Report errors, empty results, or unavailable access plainly.
