# Keep Kestra and Codex CLI for messaging

## Status

Accepted on 2026-11-29.

## Context

Agent Workflows already runs Codex CLI through a host bridge orchestrated by Kestra. ICY-211 adds a Rocket.Chat conversation that carries context between messages in a thread. The existing stack has no ready-made integration for this path. Hermes Agent was considered because its messaging gateway provides built-in connectors and conversation session management. [Hermes messaging gateway](https://hermes-agent.nousresearch.com/docs/user-guide/messaging)

## Decision

Keep the existing Kestra, host bridge, and Codex CLI stack. The bridge receives Rocket.Chat webhook events and supplies normalized arguments to one Kestra flow, which invokes a fixed conversation skill through the bridge.

## Consequences

The integration reuses the project's orchestration and inference components. The project owns event deduplication, sequential processing within each user's file queue, concurrent processing across users, and persistent Markdown history by user and thread. The flow also owns recovery of pending messages and reconciliation of uncertain reply delivery.
