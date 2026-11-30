# Kestra workflow documentation

Open skill and workflow documentation with one short sentence that explains
what it does. Put implementation details in the diagram or steps that follow.

Document every Kestra flow in its YAML and in the Orchestration section of the documentation site.

- In the flow YAML, write a Markdown description with a short introduction and a `Step` / `Execution` table. Give triggers and tasks action-oriented IDs that make their purpose clear in the Kestra graph. Document each node's role and its inputs, decisions, or results where applicable. See [Work](../../orchestration/work.yaml) and [Conversation](../../orchestration/conversation.yaml).
- Give each flow a page in `docs/orchestration/` and add it to the Orchestration sidebar. Follow the existing page structure of an introduction, a flow diagram, and a step-by-step table. Cover the triggers, decisions, failure or recovery paths, and result as applicable. See [Clean](../../docs/orchestration/cleanup.mdx).
- Update both descriptions when the flow changes and verify them against the implemented behavior.

Source: project conventions stated by the user on 2026-11-29 and 2026-11-30.
