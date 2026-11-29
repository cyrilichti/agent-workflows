---
name: done
description: >-
  Complete a pull or merge request on an explicit request in natural language
  or an invocation of `/done` or `$done`.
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
| `request` | Exact pull or merge request URL when the user identifies a specific request. |

An explicit request to complete a pull or merge request, including `/done`
or `$done`, authorizes the eligible completion without another confirmation.
If the intent to merge is unclear, clarify it before running the command.
If the item reference is missing, ask for it before running the command.
When the user identifies a specific request, resolve its exact provider URL
from the user's reference. Ask for clarification if the reference is ambiguous.

---

## Steps

### 1. Verify an Explicitly Named Request

When the user identifies a specific request, resolve the official item and its
backlinks before completing it. Run from this file's directory with the supplied
item reference or title phrase:

```sh
node ../../commands/resolve-existing-item.ts "<item>"
node ../../commands/resolve-existing-item.ts --query "<item>"
```

Use the applicable command above. Require one unambiguous linked request in
`item.request_backlinks` and compare its provider, repository, and request
number with the request the user named. Stop before completion if the link
cannot be verified or the identities differ. On a match, use the resolved
official item ID for the completion command.

### 2. Complete the Request and Item

Run from this file's directory. For an ID or native URL:

```sh
node ../../commands/done.ts "<item>"
```

For a title or search phrase:

```sh
node ../../commands/done.ts --query "<item>"
```

### 3. Report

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
