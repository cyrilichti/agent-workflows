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
