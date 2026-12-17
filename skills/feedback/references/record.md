# Record Feedback

Record one entry from the supplied observation and context. Include only the
details needed to understand the problem.

## Format

- `title` and `summary` are one line each. The index contains the linked title
  and short summary, following the guidelines and ADR indexes.
- Use `source: "user"` for a user report and `source: "agent"` for an agent
  observation. The linked Markdown file contains a title, the source, the
  workflow when known, a Context section and a Problem section.

## Save

Run from this file's directory with the actual entry fields:

```sh
node ../../../commands/publish-feedback.ts <<'JSON'
{"title":"<title>","summary":"<short description>","source":"user","workflow":"<optional workflow>","context":"<context>","problem":"<problem>"}
JSON
```

Omit `workflow` if none applies. The entry becomes available in the journal
after the PR or MR is merged.

On `published`, use the returned request link. On failure, use the returned
stage, request and branch details to resume the failed step. If a request may
already exist, look it up by source branch before opening another. If the
request was created, reuse it and remove the returned worktree from the
repository root:

```sh
git worktree remove -- "<worktree>"
```

Leave the original delivery or session checkout intact.
