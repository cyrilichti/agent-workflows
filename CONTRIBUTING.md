# Contributing to Agent Workflows

Agent Workflows turns focused agent skills into controlled delivery workflows.
Contributions should improve that delivery system rather than add standalone
prompts or duplicate upstream expertise.

## Propose a delivery skill

A delivery skill must own one clear outcome. Before writing files, describe:

- **Outcome:** what becomes true when the skill completes.
- **Trigger:** when to invoke the skill.
- **Context:** what it requires and what it preserves.
- **Sequence:** the decisions and operations it controls.
- **Skills:** which external skills it dispatches, and under which conditions.
- **Mutations:** which item or version-provider operations it can perform.
- **Approvals:** where explicit human confirmation is required.
- **Handoff:** which skill can receive the approved result next.
- **Completion:** measurable success criteria and stop conditions.

Keep the skill provider-neutral. It may choose and sequence work, but generic
commands must own repeated operations and provider adapters must own concrete
tool calls.

For a substantial new delivery skill, open an issue first with this outline so its
scope and place in the lifecycle can be agreed before implementation.

## Implement the skill

Use an existing skill such as `/write` or `/plan` as the structural reference.
A delivery skill contribution normally includes:

| Path | Responsibility |
| --- | --- |
| `skills/<name>/SKILL.md` | Entry point, routing, approvals, and boundaries |
| `skills/<name>/references/` | Detailed procedures and supporting material when needed |
| `goals/<name>-complete.md` | Outcome, success criteria, validation, and stop conditions |
| `skills/<name>/agents/openai.yaml` | Optional OpenAI/Codex display metadata |
| `docs/skills/<name>.mdx` | User documentation for the delivery command |

Describe when to use the skill in `SKILL.md` and link to detailed procedures in
`references/` where they apply. Add `agents/openai.yaml` when the skill needs a
display name, short description, or default prompt in compatible OpenAI/Codex
clients. Specialist profiles live in `skills/specialist/references/agents/`.

When the skill belongs in the main routing table, also update:

- `AGENTS.md` with its routing situation;
- `.gitignore` so the native skill is tracked;
- `docs/skills/index.mdx` with its catalog card;
- `astro.config.ts` with its documentation page;
- `docs/index.md` when it changes the product lifecycle presented on the home;
- `docs/styles/custom.css` when the skill needs its own visual identity.

If the skill needs a reusable operation that does not exist yet, add a generic
command under `commands/` and implement it for every supported provider under
`providers/`. Keep provider-specific calls in the provider adapters.

## Add external skill dependencies

Prefer a focused, maintained upstream skill over copying specialist instructions
into this repository. Declare each external skill dependency in
`skills-lock.json`.

From the repository root, add the dependency with:

```bash
npx skills add <owner/repository> --skill <skill-name>
```

Then verify that:

- `skills-lock.json` records the source, path, and computed hash;
- the procedure loads the dependency's `SKILL.md` from its directory under `skills/`;
- the procedure explains why and when that skill is selected;
- restored external skill files remain ignored and are not committed;
- the upstream skill license permits the intended use.

Commit the lock-file change. Avoid adding overlapping dependencies unless the
skill has an explicit routing rule
that distinguishes them.

## Preserve control boundaries

Delivery skills may inspect context autonomously, but consequential mutations must stay
explicit. Require human approval before operations such as:

- creating or updating work items;
- assigning or transitioning an item;
- creating commits or pushing branches;
- publishing a review or changing a request;
- merging a request or completing its official item.

The skill must also define what happens when approval is declined or an
operation fails. A failure must stop cleanly without pretending the goal was met.

## Validate the contribution

Restore declared skills when the lock file changed:

```bash
npx skills experimental_install
```

Build the documentation and check the patch:

```bash
ASTRO_TELEMETRY_DISABLED=1 npm run build
git diff --check
```

Read the complete skill from its entry point and verify at least:

- the successful path;
- a declined approval;
- an external operation failure;
- every supported provider path affected by the contribution;
- the handoff to another skill, when one exists.

Do not commit generated documentation output, restored external skills, local
provider configuration, or generated plans.

## Open the pull request

Keep one delivery skill or one focused behavior change per pull request. The PR should
include:

- the delivery problem and intended outcome;
- the skill trigger, boundaries, and handoff;
- each added skill dependency, its upstream source, and why it is needed;
- every provider mutation and its approval boundary;
- validation performed and providers covered;
- screenshots when documentation or visual identity changed.

Use a clear title such as `feat(skills): add /<name>`. Link the proposal issue
when one exists, and call out any behavior that remains intentionally out of
scope.
