---
title: Installation
description: Add Agent Workflows to a project.
---

Install Git, Node.js 24 or later, and `npx` in the environment where your coding agent runs the delivery skills.

From the project root, install the Agent Workflows bootstrap Skill:

```bash
npx skills add cyrilichti/agent-workflows --skill agent-workflows
```

Then invoke it explicitly from your agent:

```text
/agent-workflows
```

The same command installs a new project or updates an existing installation.

The bootstrap installs native skills and their dependencies under `.agents/skills/`.
It replaces the root `AGENTS.md` with routes to the installed skills, including
`.agents/skills/specialist/SKILL.md` for specialist routing. It also replaces the
managed directories under `.agents/` and preserves project plans in `.agents/plans`.

Select your item and version providers, then configure their access as described
in [Providers](/agent-workflows/providers/) before using the [delivery skills](/agent-workflows/skills/).
