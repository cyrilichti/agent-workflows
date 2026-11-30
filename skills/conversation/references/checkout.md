# Resolve the Checkout

## Steps

### 1. Find Candidate Checkouts

Use the question and thread to identify the project. If they do not establish
its checkout, list local Git checkouts. Run from the bridge's working
directory:

```sh
node commands/resolve-local-project-directory.ts --list-clones
```

### 2. Select the Checkout

Use the returned paths as candidates. Keep local Git checkouts that contain
`agent-workflows.yaml` and
`.agents/skills/agent-workflows/SKILL.md` (`skills/agent-workflows/SKILL.md` in
the Agent Workflows source checkout). A configured Git remote is optional.
Apply the same check to a checkout identified in the thread and to the
bridge's checkout.

Match the project named or described in the question to the candidates. Read
their README files when the names are insufficient. Ask a focused question if
no project can be identified or if choosing among plausible projects would
change the answer.

Run project commands from the selected checkout. In command examples,
replace `<commands>` with `.agents/commands`, or `commands` in the source
checkout.
