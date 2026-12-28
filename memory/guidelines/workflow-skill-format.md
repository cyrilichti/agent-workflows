# Workflow skill format

When adding, updating, or reviewing a workflow entry point under
`skills/<name>/SKILL.md`, use the structure shared by the existing workflow
skills:

- Put mandatory rules and goal files under `Required Context`. Resolve their
  paths from the skill file's directory.
- Declare required and optional inputs in an `Input` table with `Input` and
  `Description` columns. State what to do when a required input is missing.
- Use `Steps` for a sequential workflow or `Branch Routing` for workflows
  that select a procedure.

For skills that let the caller identify an existing ticket, use `item` as the
input name and accept an item ID, native URL, title, or search phrase. Resolve
title and search inputs with
[`resolve-existing-item.ts`](../../commands/resolve-existing-item.ts) using
`--query`. If several tickets match, let the caller select the ticket and
continue with its ID.

Write command paths relative to the file containing the instructions. When a
command needs a different working directory, resolve its path from the
instruction file's directory and specify where to run it. Follow the
[command invocation format](commands-and-providers.md#command-invocations-in-skills).

See [Done](../../skills/done/SKILL.md) for a sequential workflow and
[Sandbox](../../skills/sandbox/SKILL.md) for branch routing.

Source: user review of [PR #323](https://github.com/cyrilichti/agent-workflows/pull/323).
