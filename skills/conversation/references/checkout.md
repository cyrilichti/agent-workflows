# Project lookup

## Required Context

From this file's directory, read the rule before starting the project lookup:

```sh
cat ../../../rules/secret-confidentiality.md
```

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

Match the question and thread to the candidates. Read their README files when
the names are insufficient. If several projects remain plausible, ask which
one the user means and wait for the answer before continuing. If none matches,
ask the user to identify the project.

Run project commands from the selected checkout. In command examples,
replace `<commands>` with `.agents/commands`, or `commands` in the source
checkout.

### 3. Answer the Project Question

Read the relevant code or documentation in the selected local checkout and
answer the question.
