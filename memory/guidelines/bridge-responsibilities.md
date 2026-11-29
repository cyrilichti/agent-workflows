# Bridge responsibilities

Keep the bridge generic. It remotely executes project scripts through `/scripts`, forwards inference requests through `/`, and collects traces for model calls.

Put workflow-specific orchestration in Kestra and deterministic operations in `commands/`. Keep event handling, queues, message persistence, and external replies out of the bridge. Give the model the current request and the context it needs to answer it.

Keep integrations simple. Put provider-specific behavior in `providers/` and select installed providers with environment or Kestra configuration. Adding a provider should leave the bridge and shared workflow code unchanged.

Source: project convention stated by the user on 2026-11-29.
