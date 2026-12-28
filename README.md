# <sub><picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/agent-workflows-logo-dark.svg"><img src="./docs/assets/agent-workflows-logo.svg" width="36" height="36" alt=""></picture></sub> Agent Workflows

**Turn a ticket into reviewed code. Keep the final say.**

[Documentation](https://cyrilichti.github.io/agent-workflows/) ·
[Installation](https://cyrilichti.github.io/agent-workflows/installation/) ·
[Skills](https://cyrilichti.github.io/agent-workflows/skills/) ·
[Sandbox][sandbox] ·
[Orchestration](https://cyrilichti.github.io/agent-workflows/orchestration/)

Use the same delivery workflows with your agent or through orchestration. This no-code approach takes approved plans to reviewed code, while you keep the final merge decision.

## Install in your project

Node.js 24 or later must be available in the environment where your coding agent runs the delivery skills.

From the project root, install the bootstrap skill:

```bash
npx skills add cyrilichti/agent-workflows --skill agent-workflows
```

Then invoke `/agent-workflows` in your coding agent to install or update the delivery skills and choose your providers. Follow the [installation guide](https://cyrilichti.github.io/agent-workflows/installation/) for prerequisites and setup.

## Orchestrate delivery or code with your agent

<table>
  <tr>
    <td width="48%" valign="middle">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/readme-orchestration-dark.png">
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/readme/readme-orchestration-light.png">
        <img width="100%" src="./docs/assets/readme/readme-orchestration-light.png" alt="The documentation home page illustration: plans move along an isometric conveyor through Build, Test, and Review, becoming reviewed changes.">
      </picture>
    </td>
    <td valign="middle">
      <h3>Orchestrate delivery</h3>
      <p>Approve a plan, then let orchestration pick up the prepared work. It carries the change through delivery and review, then brings it back for your merge decision.</p>
      <p><a href="https://cyrilichti.github.io/agent-workflows/orchestration/">Set up orchestration →</a></p>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="48%" valign="middle">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/readme-agent-demo-dark.png">
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/readme/readme-agent-demo-light.png">
        <img width="100%" src="./docs/assets/readme/readme-agent-demo-light.png" alt="The documentation demo shows an AI search ticket conversation and, behind the scenes, the /write workflow selecting a focused skill.">
      </picture>
    </td>
    <td valign="middle">
      <h3>Code with your agent</h3>
      <p>Describe your goal in natural language. A focused workflow guides the conversation and selects the right skill for each step, from shaping the ticket to delivery.</p>
      <p><a href="https://cyrilichti.github.io/agent-workflows/skills/">Explore the delivery skills →</a></p>
    </td>
  </tr>
</table>

## Delivery skills

- Shape the work with [`/write`](https://cyrilichti.github.io/agent-workflows/skills/write/) to draft or revise a ticket, [`/refine`](https://cyrilichti.github.io/agent-workflows/skills/refine/) to split a large ticket, and [`/plan`](https://cyrilichti.github.io/agent-workflows/skills/plan/) to prepare a plan for approval.
- Start delivery with [`/pick`](https://cyrilichti.github.io/agent-workflows/skills/pick/) to select, plan, and start a ticket, [`/hotfix`](https://cyrilichti.github.io/agent-workflows/skills/hotfix/) to report and start an urgent fix, or [`/sandbox`][sandbox] to set up or remove an isolated environment.
- Preview on demand with [`/preview`](https://cyrilichti.github.io/agent-workflows/skills/preview/) to open a ticket’s latest available source commit before merge.
- Implement and review with [`/work`](https://cyrilichti.github.io/agent-workflows/skills/work/) to execute the approved plan, [`/ready`](https://cyrilichti.github.io/agent-workflows/skills/ready/) to prepare the changes for review, [`/inspect`](https://cyrilichti.github.io/agent-workflows/skills/inspect/) to review the request, and [`/done`](https://cyrilichti.github.io/agent-workflows/skills/done/) to merge and close the ticket.

- Maintain project conventions with [`/guidelines`](https://cyrilichti.github.io/agent-workflows/skills/guidelines/) to find, record, or organize them.

## Agent Workflows

- [Work](https://cyrilichti.github.io/agent-workflows/orchestration/work/) runs a planned ticket through implementation and review.
- [Clean](https://cyrilichti.github.io/agent-workflows/orchestration/cleanup/) removes local and remote delivery branches for completed tickets with merged requests.
- [Conversation](https://cyrilichti.github.io/agent-workflows/orchestration/conversation/) responds in the original message thread using its conversation history.

## Project memory (RAG)

`/plan` looks up relevant project guidelines and accepted architecture decision
records (ADRs). `/work` looks up the guidelines that apply to each todo. Confirmed
corrections that establish a lasting convention update the guidelines, and
qualifying architecture decisions are recorded as ADRs after plan approval.

## Run work in parallel

`/sandbox` runs work items in isolated environments so they can run side by side.
It creates a Git worktree and copies local files, including any existing `.env`
files. When the approved plan needs running services and Compose is configured,
it resolves the repositories listed in the READMEs recursively, prepares their
worktrees with their local files, and starts the projects' Compose services in
a Docker sandbox, dependencies first. The Docker disk size is configurable.
The environment is removed after delivery or on request.

[Prepare or remove a sandbox →][sandbox]

[sandbox]: https://cyrilichti.github.io/agent-workflows/skills/sandbox/

## Connect your tools

Choose a work tracker and a code host. Orchestration also needs an AI provider.

<table width="100%">
  <thead>
    <tr><th width="10%" align="center">Logo</th><th width="90%" align="left">Provider and use</th></tr>
  </thead>
  <tbody>
    <tr>
      <td width="10%" align="center"><img src="./docs/assets/readme/provider-logos/linear.svg" width="28" height="28" alt="Linear logo"></td>
      <td><strong>Linear</strong> — Manage tickets and approved plans; workflows update comments, labels, and status.</td>
    </tr>
    <tr>
      <td width="10%" align="center"><img src="./docs/assets/readme/provider-logos/clickup.svg" width="28" height="28" alt="ClickUp logo"></td>
      <td><strong>ClickUp</strong> — Manage tasks and approved plans; workflows update comments, tags, and status.</td>
    </tr>
    <tr>
      <td width="10%" align="center">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/provider-logos/github-dark.svg">
          <img src="./docs/assets/readme/provider-logos/github.svg" width="28" height="28" alt="GitHub logo">
        </picture>
      </td>
      <td><strong>GitHub</strong> — Create branches and pull requests, and review changes where your code lives.</td>
    </tr>
    <tr>
      <td width="10%" align="center"><img src="./docs/assets/readme/provider-logos/gitlab.svg" width="28" height="28" alt="GitLab logo"></td>
      <td><strong>GitLab</strong> — Create branches and merge requests, and review changes where your code lives.</td>
    </tr>
    <tr>
      <td width="10%" align="center"><img src="./docs/assets/readme/provider-logos/codex.svg" width="28" height="28" alt="Codex logo"></td>
      <td><strong>Codex CLI</strong> — Run orchestration's AI tasks locally with your authenticated CLI.</td>
    </tr>
  </tbody>
</table>

[Set up work and code providers →](https://cyrilichti.github.io/agent-workflows/providers/) ·
[Configure orchestration →](https://cyrilichti.github.io/agent-workflows/orchestration/)

## Roadmap

- [x] Provide Skills that can be used independently for each stage of development.
- [x] Route requests to delivery skills through `AGENTS.md`.
- [x] Match specialized agent profiles with the Skills suited to each task.
- [x] Orchestrate the delivery cycle with Kestra and the bridge.
- [x] Trace the bridge's AI calls in Langfuse.
- [x] Use hybrid agent workflows that combine agent instructions with programmatic steps.
- [x] Reduce token use by limiting the context reinjected after each command.
- [x] Add a hotfix skill.
- [x] Use sandboxes when running agent workflows.
- [x] Define RAG for installed projects.

## Contribute

Read [Contributing](./CONTRIBUTING.md) to propose a workflow or improve an existing one. For help or responsible reporting, see [Support](./SUPPORT.md) and [Security](./SECURITY.md). Community participation follows the [Code of Conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE)
