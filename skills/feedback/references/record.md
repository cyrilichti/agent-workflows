# Record Feedback

Use the supplied observation and context to record one feedback entry. Apply
`rules/secret-confidentiality.md` before passing anything to the command.
Include only the details needed to understand the behavior.

## Format

- `title` and `summary` are one line each. The index contains the linked title
  and short summary, following the guidelines and ADR indexes.
- The linked Markdown file contains a title, the `user` or `agent` source,
  the workflow when known, a Context section and a Problem section.

## Save

Run from this file's directory with the actual entry fields:

```sh
node ../../../commands/publish-feedback.ts <<'JSON'
{"title":"<title>","summary":"<short description>","source":"user","workflow":"<optional workflow>","context":"<context>","problem":"<problem>"}
JSON
```

Omit `workflow` if none applies. The command creates an isolated worktree
under `~/sandboxes/` from the remote target branch, commits only the entry and
index, pushes a dedicated branch, opens a PR or MR, and removes the worktree
after confirmation. The entry becomes available in the journal after merge.

On `published`, use the returned request link. On failure, use the returned
stage, request and branch details to resume the failed step. If a request may
already exist, look it up by source branch before opening another. If the
request was created, reuse it and finish removing the returned worktree with
`git worktree remove`. Leave the original delivery or session checkout intact.
