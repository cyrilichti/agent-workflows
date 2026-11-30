# Project lookup

## Steps

### 1. Resolve the Checkout

Use references in the question and thread to identify the relevant Git checkout
with Agent Workflows installed. When discovery is needed, run the existing
command:

```sh
node "<workflowRoot>/commands/resolve-local-project-directory.ts" --list-clones
```

Check candidates for `agent-workflows.yaml` and
`.agents/skills/agent-workflows/SKILL.md` (`skills/agent-workflows/SKILL.md` in
the source checkout). Ask a focused question if choosing among plausible
projects would change the answer.

### 2. Read the Project

Read the relevant files in the selected checkout.
