---
name: done
description: >-
  Complete the pull or merge request linked to an item when explicitly asked
  in natural language or invoked with `/done` or `$done`.
disable-model-invocation: true
---

# Done

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command; skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/git-authorization.md ../../rules/skill-activation.md ../../rules/inclusive-wording.md ../../rules/user-facing-output.md ../../rules/mutation-response.md ../../goals/done-complete.md
```

---

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |

An explicit request to complete the item's linked request, or an invocation of
`/done` or `$done`, authorizes the eligible completion without another
confirmation. Ask for the item reference if it is missing. Clarify whether the
user authorizes completion of the item's linked request if that intent is unclear.

---

## Steps

### 1. Complete the Request and Item

Run from this file's directory. For an ID or native URL:

```sh
node ../../commands/done.ts "<item>"
```

For a title or search phrase:

```sh
node ../../commands/done.ts --query "<item>"
```

### 2. Report

Use the final result contract below. On failure, put the returned `stage` and
`reason` after the block.

## Final Result Contract

Use this block for every terminal `/done` result:

```markdown
## Done result

**Request <provider/repository#ID>:** <observed request result>
**Item <ID>:** <observed item result>

**Remaining:** <exact request or item action; omit when none or no actionable next step is known>
```

- Report observed states rather than intended states.
- Lead with the observed request and item results without another subheading.
- Keep both identities visible; use `unavailable` if one could not be resolved.
- Include `Remaining` only when the command supplies one exact actionable
  mutation.
