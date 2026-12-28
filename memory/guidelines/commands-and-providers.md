# Commands and providers

Name and structure each workflow command around its functional objective. Keep
the command's interface and shared orchestration independent of the provider.

When an operation depends on a provider, resolve the active provider from
`agent-workflows.yaml` using the setting for that operation (`item.provider` or
`version.provider`). Use [`resolveItemProvider`](../../commands/resolve-item-provider.ts)
to resolve `item.provider`. Load the corresponding module under
`providers/<provider>/` and delegate the provider-specific operation to it.

For example, [`link-request-to-item`](../../commands/link-request-to-item.ts)
builds the backlink comment, reads `item.provider`, and calls `addBacklink` from
the selected provider's `add-request-backlink.ts` module.

Source: project convention stated by the user on 2026-11-29.

## Command invocations in skills

Put every executable command a skill asks the agent to run in a fenced code
block with the appropriate language tag. Identify the working directory when
it matters, and show the arguments and input with the command. For each invocation, include only what the agent needs to run the command,
use its result, or handle a failure. Omit descriptions of internal behavior
that do not affect those actions or decisions. Apply this format to commands
in every language and to both normal and recovery steps.

See the [feedback recording procedure](../../skills/feedback/references/record.md)
for shell commands and a Node command with JSON input.

Source: project convention clarified by the user on 2026-12-13.

Source: project convention clarified by the user in the review of
[PR #323](https://github.com/cyrilichti/agent-workflows/pull/323).
