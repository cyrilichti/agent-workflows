---
name: hotfix
description: Create an item for an urgent bug and start delivery.
disable-model-invocation: true
---

# Hotfix

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command; skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/skill-activation.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../goals/hotfix.md
```

---

## Input

| Input | Description |
| --- | --- |
| `report` | Available request and conversation context to qualify. |
| `destination reference` | Explicit destination when present. |
| `current project name` | Active project name when present. |

## Steps

### 1. Qualify the Request

Follow [Qualify the Request](references/qualify.md). Continue below only for
an urgent defect. When Conversation already qualified the same report, reuse
that outcome unless new information changes it.

### 2. Resolve the Destination

Run from this file's directory with the explicit destination reference or
current project name, if available. Omit `reference` when neither exists:

```sh
node ../../commands/resolve-item-destination.ts <<'JSON'
{"reference":"<destination reference or current project name>"}
JSON
```

On `needs_reference` or `not_found`, ask for a more precise destination and
repeat. On `ambiguous`, ask with `../../templates/select-option.md` using each
returned candidate's readable `label` and internal `value`; include `Refine
destination reference` when all matches are only `possible`. On refinement,
repeat with the new reference. On failure, report `stage` and `reason`, then
stop.

### 3. Draft the Item

Use the supplied report directly. Ask one focused question only when missing
information prevents identifying the failure or the intended correction.
Otherwise draft immediately. Do not inspect code, infer a technical cause,
or invoke `/write` qualification or reformulation loops.

Write a concise title and Markdown body describing the symptom, impact,
expected result, and how to verify the correction when known. Retain supplied
reproduction steps and evidence. Omit unknown optional details rather than
asking for them or inventing facts.

### 4. Save the Item

Once the destination and required report information are available, create the
item with the drafted title and body and the selected destination. Run once
from this file's directory:

```sh
node ../../commands/save-item.ts <<'JSON'
{"mode":"create","title":"<drafted title>","body":"<drafted Markdown body>","destination":<selected destination JSON>}
JSON
```

On failure, report `stage` and `reason`, then stop. On `saved`, retain the
save result and continue with the saved `item_id`.

### 5. Apply Labels

Run from this file's directory for the required label:

```sh
node ../../commands/apply-item-label.ts <<'JSON'
{"item_id":"<saved item ID>","label":"agent-shaped"}
JSON
```

Require `applied: true`. On failure, report the saved item and returned
`reason` and `stage` when available, then stop without invoking `/pick`.

Then run the same command for the tracking label:

```sh
node ../../commands/apply-item-label.ts <<'JSON'
{"item_id":"<saved item ID>","label":"hotfix"}
JSON
```

Report the saved item with its link when available and both label results.
Require `applied: true` for `hotfix` before continuing to `/pick`, since
`/work` uses that label to select the delivery base. On failure, report the
returned `reason` and `stage` when available and stop.

### 6. Continue to Pick

Follow `../../skills/pick/SKILL.md` with:

```text
item: saved item ID
validation_level: minimal
```
