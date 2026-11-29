---
name: guidelines
description: Record durable project conventions from user feedback, find conventions relevant to a task, or reorganize the catalog on request.
---

# Guidelines

Use the consuming project's repository root, including when these instructions
are installed under `.agents/` or the project is checked out in a worktree.
Keep the catalog in the project's `memory/guidelines/` directory so it can
be shared across sessions and preserved by workflow updates.

## Catalog

`memory/guidelines/index.md` is the entry point. The
[`/agent-workflows` bootstrap](../agent-workflows/SKILL.md) initializes it
during installation and updates. Each entry is a relative Markdown link to a
topic file followed by a brief condition that describes when to read it. For
example:

```markdown
- [HTTP controllers](http-controllers.md) — Adding or changing an HTTP endpoint or controller.
```

## Find

Open `memory/guidelines/index.md` and use the task or decision at hand, along
with any known component or file paths, to match the conditions in the index.
Open only the matching topic files and use their applicable conventions as
context. If nothing applies, continue with the existing project context. This
mode is read-only.

## Other Modes

For these modes, follow `../../rules/skill-activation.md` for the announcement,
then read the selected procedure.

- For a durable convention, read and follow [Record](references/record.md).
- On a request to reorganize the catalog, read and follow [Curate](references/curate.md).
