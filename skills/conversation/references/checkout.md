# Resolve the Checkout

Use the question and thread to identify the relevant Git checkout with Agent
Workflows installed. When discovery is needed, run this from the bridge's
working directory:

```sh
node commands/resolve-local-project-directory.ts --list-clones
```

Check candidates for `agent-workflows.yaml` and
`.agents/skills/agent-workflows/SKILL.md` (`skills/agent-workflows/SKILL.md` in
the source checkout). Ask a focused question if choosing among plausible
projects would change the answer.

Run project commands from the selected checkout. In command examples,
replace `<commands>` with `.agents/commands`, or `commands` in the source
checkout.
