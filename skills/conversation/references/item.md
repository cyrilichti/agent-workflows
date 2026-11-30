# Item lookup

## Steps

1. Read `item.provider` in the selected checkout's `agent-workflows.yaml`.
2. Use a compatible read command from the checkout, such as
   `resolve-existing-item.ts` with an ID, URL, or `--query`. Look under
   `.agents/commands/`, or `commands/` in the Agent Workflows source checkout.
   When no read command covers the request, use the configured provider's
   `clickup-cli` or Linear CLI (`linear`) in read-only mode.
