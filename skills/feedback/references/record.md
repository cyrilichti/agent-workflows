# Record Feedback

## Verify the Observation

Use the publication remote's push URL, resolved with `requestRemoteForProject`
in `commands/resolve-request.ts`. Run `git ls-remote --symref <push-url> HEAD`
to identify its default branch and commit. Fetch the commit if needed, then
inspect it with `git show` or reproduce the problem in an isolated checkout
of that commit. Keep the active checkout intact.

Proceed to Save only when the evidence confirms the problem on that revision.
If the problem is specific to local or unmerged changes, or confirmation is
unavailable, end the recording procedure and continue the active task.

For a confirmed problem, use the supplied observation and context to record
one entry. Include the evidence from the default branch needed to understand
the problem.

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

Omit `workflow` if none applies. The entry becomes available in the journal
after the PR or MR is merged.

On `published`, use the returned request link. On failure, use the returned
stage, request and branch details to resume the failed step. If a request may
already exist, look it up by source branch before opening another. If the
request was created, reuse it and finish removing the returned worktree with
`git worktree remove`. Leave the original delivery or session checkout intact.
