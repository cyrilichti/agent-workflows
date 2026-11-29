# Plan Execute

## Input

| Input | Requirement |
| --- | --- |
| `task_context` | Objective, problem, and expected outcome |
| `entry_mode` | `workflow` or `standalone` |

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

Before choosing an approach, open `memory/adr/index.md` at the consuming
project's repository root. Read the architecture decision records (ADRs)
linked by titles relevant to the work and use the decisions in force to shape
the approach. Resolve conflicts through Step 3 before presenting the plan
for approval. If the index is missing, check existing numbered ADR files
directly. Continue when no ADR applies.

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
other relevant validation checks.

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

Use `Approve plan and autonomous delivery` in `workflow` mode, or `Approve
plan` in `standalone` mode. In `workflow` mode, explain that approval
authorizes non-empty commits, normal pushes, request creation and promotion,
request comments, item transitions and labels, review publication, and
corrective loops through successful `/inspect`; it does not authorize merge,
completion, or `/done`. In `standalone` mode, explain that approval covers the
plan and, for an official item, publication and labeling, without starting
delivery.

Ask once with `../../../templates/select-option.md`:

```text
question: What do you want to do with this plan?
options:
- <resolved approval option>
- Adjust plan
```

On `Adjust plan`, give the adjustment to the active author, then present the
revised complete plan and ask again.

### 5. Record Approved Decisions

After explicit plan approval, record a new decision as an ADR only when all
three conditions apply:

- Reversing it would carry a meaningful cost.
- Someone reading the code without context would wonder why it was chosen.
- The choice reflects a real trade-off between viable alternatives.

When a decision qualifies, load and announce `recording-decisions` and its
upstream `technical-writing` prerequisite, installed under the alias
`recording-decisions-technical-writing`. From this procedure's directory,
read the prerequisite first, followed by the ADR skill:

```sh
cat ../../recording-decisions-technical-writing/SKILL.md
cat ../../recording-decisions/SKILL.md
```

Use the Nygard template in `recording-decisions` to draft each approved ADR.
This procedure defines when and where to record it.

Create `memory/adr/` at the consuming project's repository root if needed.
Number new ADR files sequentially above the highest existing number, starting
at `0001`, and use filenames such as `0001-short-decision-title.md`. Preserve
existing files and reuse matching records on retry.

Update `memory/adr/index.md` with a relative Markdown link for each record,
using its ADR title as the link text. When creating the index, start
with a heading and include any existing numbered ADRs. Preserve existing
entries and add each new file once. Finish recording and indexing the ADRs
before returning the approved plan.

Return the approved plan to the calling context branch after this step.
