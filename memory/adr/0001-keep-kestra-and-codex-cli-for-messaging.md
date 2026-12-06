# Keep Kestra and Codex CLI for messaging

## Status

Accepted on 2026-11-29. Superseded by [Orchestrate conversation inference in Kestra](0002-orchestrate-conversation-inference-in-kestra.md) on 2026-12-01.

## Scope

Consult for the history of the messaging stack choice between Kestra, the host bridge, Codex CLI, and Hermes Agent. For changes to message processing, consult the superseding [ADR 0002](0002-orchestrate-conversation-inference-in-kestra.md).

## Context

Agent Workflows already runs Codex CLI through a host bridge orchestrated by Kestra. ICY-211 adds a Rocket.Chat conversation that carries context between messages in a thread. The existing stack has no ready-made integration for this path. Hermes Agent was considered because its messaging gateway provides built-in connectors and conversation session management. [Hermes messaging gateway](https://hermes-agent.nousresearch.com/docs/user-guide/messaging)

## Decision

Keep the existing Kestra, host bridge, and Codex CLI stack. Messaging providers send webhook events to one Kestra flow. Rocket.Chat is the first adapter. Kestra calls project commands through the generic script endpoint. Those commands manage the conversation and send requests for the current message to the generic model endpoint, which records inference traces.

## Consequences

The integration reuses the project's orchestration and inference components. The project owns event deduplication, sequential processing within each user's file queue, separate queues across users, and persistent Markdown history by user and thread. Model requests share the existing bridge capacity. The flow also owns recovery of pending messages and reconciliation of uncertain reply delivery.
