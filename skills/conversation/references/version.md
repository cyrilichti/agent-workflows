# Version lookup

## Steps

1. Follow [Resolve the Checkout](project.md#1-resolve-the-checkout). Use local
   Git for local branches and checkout status.
2. For remote information, read `version.provider` in the checkout's
   `agent-workflows.yaml` and use a compatible read command, such as
   `resolve-request.ts` for an open request. Look under `.agents/commands/`,
   or `commands/` in the Agent Workflows source checkout. When no read command
   covers the request, use the configured provider's `gh` or `glab` in
   read-only mode.
