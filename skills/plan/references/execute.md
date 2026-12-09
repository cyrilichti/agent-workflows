# Plan Execute

## Input

| Input | Requirement |
| --- | --- |
| `task_context` | Objective, problem, and expected outcome |
| `entry_mode` | `workflow` or `standalone` |
| `validation_level` | Optional in workflow mode, `standard` (default) or `minimal` |

## Steps

### 1. Assess the Delivery Unit

Run `../../../commands/assess-refinement-need.md` with:

```text
context: task_context
```

Continue only on `refinement-not-needed`. On `needs-refinement`, return the exact
findings to the caller in `workflow` mode, or report them and stop in
`standalone` mode. Create no plan file before this decision.

Follow `../../specialist/SKILL.md` once with `task_context` to activate the plan author.
The author may inspect technical context read-only. Run the same assessment
again if that inspection reveals separately deliverable units.

### 2. Author the Plan

The specialist is the sole author. From this file's directory, load applicable
Skills in one `cat` command. Include `planning-and-task-breakdown` for every
plan. Include `source-driven-development` only when a decision depends on an
unverified external versioned fact; use it only to verify and cite that fact.
Include `guidelines` when a project convention could affect the deliverables.
Omit paths for Skills already active, and skip the command when none remain:

```sh
cat ../../planning-and-task-breakdown/SKILL.md ../../source-driven-development/SKILL.md ../../guidelines/SKILL.md
```

Announce each newly loaded Skill.

If a project convention could affect the deliverables, use the `guidelines`
skill’s `find` mode before deciding what to deliver.

Before choosing an approach, open the project's `memory/adr/index.md`.
Match the index entries' consultation criteria against the task and affected
components, then open the matching architecture decision records (ADRs).
Follow `Superseded by` links and apply only ADRs with status `Accepted`.
Resolve conflicts through Step 3 before approval.

Write the plan under `../../../plans/{YYYY-MM-DD}-{objective-slug}.plan.md` with a
lowercase kebab-case slug of at most 40 characters; append `-2`, `-3`, etc.
when the filename exists. Its project-relative path is the canonical plan
reference and its H1 is the plan name. Use only supplied or inspected context,
the fewest small, verifiable todos, and this format:

```markdown
# <Plan title>

<for an official item: **Ticket :** [<exact item ID>](<exact item URL>)>

## Overview

<one-line objective and approach>

## Objective

<what must be achieved>

## Problem

<what must be solved and why it matters>

## Expected Outcome

<how success will be recognized>

## Steps

1. ○ <one-sentence actionable step>

## Validation

- [ ] <how the work will be checked>
```

Include `## Overview` only when a one-line summary of the approach helps the
reader. When one short paragraph can explain both what must be achieved and
why, replace `## Objective` and `## Problem` with one
`## Objective and Problem` section. State the intended change explicitly in
that paragraph. Use separate sections when the objective and problem need more
context.

The numbered `## Steps` list alone defines todo content, order, and state.
Use `○` pending, `◐` in progress, `✓` completed, or `⊘` cancelled between
number and content. Begin every todo pending; allow at most one in progress.
Only `/work` appends corrective todos, and cancellation requires explicit user
confirmation. Do not infer todo state from Validation checkboxes. Preserve
step text and order when changing state. Add `## Open Questions` only for
unresolved decisions. Use the exact supplied item ID and URL; omit the ticket
line for standalone plans. Add no other item, provider, Git, or request
metadata, Skill-specific format, estimate, file list, or checkpoint.

For the initial plan and every revision, including verification gaps found
during review, include a browser-based functional check in `## Validation`
only when the official item or standalone planning request explicitly asks
for browser-based validation. UI-related work alone does not qualify. Keep
other relevant validation checks for `standard` validation.

Give the active author the effective validation level for the initial plan and
every revision, including revisions after review or a user adjustment. With
`minimal` validation, keep the `## Validation` checks needed to confirm the fix
and cover directly related regressions. Consider any explicitly requested
validation when identifying those checks. Follow the same confirmation step
for both validation levels.

For high-risk or unfamiliar decisions, load and announce
`doubt-driven-development` and invoke one fresh-context reviewer with the
affected decision excerpts and `task_context` plus the plan contract. Apply
CLAIM, EXTRACT, DOUBT, and RECONCILE once. Pass no planning history or author
reasoning. Ask the same author for one revision: implementation gaps become
todos, verification gaps become Validation, and unresolved decisions become
Open Questions. Report remaining substantive uncertainty.

### 3. Resolve Material Questions

Collect answers to every question that could change Objective, Expected
Outcome, todos, their order, or Validation. Give answers to the same author and
require a complete revised plan until no material question remains.

### 4. Confirm the Plan

Present the complete final plan, then show:

```markdown
**Plan ready — <plan H1>**

[Open plan](<canonical plan file link>)

- **Todos:** <number of steps>
```

If the final plan contains new decisions that meet the criteria in Step 5,
summarize the decisions to record alongside the approval prompt. Explain that
approval records them in `memory/adr/`.

In `workflow` mode, tell the user in one sentence that **Start work** runs
delivery through pull or merge request review. In `standalone` mode, explain
that approval covers the plan and, for an official item, publication and
labeling, without starting delivery.

Ask once with `../../../templates/select-option.md`. In `workflow` mode, use:

```text
question: Ready to start work?
options:
- Start work
- Adjust plan
```

Treat the localized `Start work` choice as explicit plan approval. Complete
Step 5 before returning the approved plan.

In `standalone` mode, use:

```text
question: What do you want to do with this plan?
options:
- Approve plan
- Adjust plan
```

On the localized `Adjust plan` choice in either mode, give the adjustment to the
active author, then present the revised complete plan and ask again.

### 5. Record Approved Decisions

After explicit plan approval, record a new decision as an ADR only when all
three conditions apply:

- Reversing it would carry a meaningful cost.
- Someone reading the code without context would wonder why it was chosen.
- The choice reflects a real trade-off between viable alternatives.

When a decision qualifies, load and announce
`architecture-decision-record-skill`. Read it from this procedure's directory:

```sh
cat ../../architecture-decision-record-skill/SKILL.md
```

Use its bundled Nygard template and writing guide to draft each approved ADR
with status `Accepted`.

Write each ADR to `memory/adr/NNNN-short-decision-title.md`. Start at `0001`
or increment the highest existing number. Reuse matching records on retry.

When an approved decision replaces an earlier ADR, set the earlier ADR's
status to `Superseded by` with a link to the new ADR. Link back from the new
ADR.

Add one relative link per new ADR to `memory/adr/index.md`, using its title
as the link text. Follow it with one sentence describing the changes or
components that warrant consulting the ADR. When superseding an ADR, update
its index entry to state that it is superseded and link to the replacement.
