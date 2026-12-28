# Skill and workflow documentation

Every skill page in `docs/skills/` and every workflow page in
`docs/orchestration/` must use this structure, in this order:

1. A short introduction that opens with one sentence explaining what the skill or workflow does.
2. A diagram that shows how it works.
3. A step-by-step table that explains what happens at each step.

On skill pages, use the site's shared `write-flow` diagram and
`workflow-steps` detail table. Give them headings matching neighboring pages,
such as “How `/pick` routes the item” and “What `/pick` does.”
If the workflow calls external skills, include a linked “Skills used under
the hood” recap between the diagram and the table. Include each skill's role
and use the singular heading for one skill.

Keep the introduction brief and put execution details in the diagram and
table. See [Pick](../../docs/skills/pick.mdx) for the page structure,
[Inspect](../../docs/skills/inspect.mdx) for an external skill recap, and
[Clean](../../docs/orchestration/cleanup.mdx) for a workflow page.

Document every Kestra flow in its YAML and in the Orchestration section of the documentation site.

- In the flow YAML, write a Markdown description with a short introduction and a `Step` / `Execution` table. Give triggers and tasks action-oriented IDs that make their purpose clear in the Kestra graph. Document each node's role and its inputs, decisions, or results where applicable. See [Work](../../orchestration/work.yaml) and [Conversation](../../orchestration/conversation.yaml).
- Give each flow a page in `docs/orchestration/` and add it to the Orchestration sidebar. Cover the triggers, decisions, failure or recovery paths, and result as applicable.
- Update both descriptions when the flow changes and verify them against the implemented behavior.

Source: project conventions stated by the user on 2026-11-29 and 2026-11-30, with the site-wide page format clarified on 2026-12-06.

The user clarified the shared skill page layout and the external skill recap
in the review of [PR #323](https://github.com/cyrilichti/agent-workflows/pull/323).
