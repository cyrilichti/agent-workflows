# Persist the hotfix stage per conversation thread

## Status

Accepted on 2026-12-02.

## Context

A hotfix requested in Conversation may pause while the requester identifies
the project, clarifies the report, or approves the plan. Conversation uses one
inference per incoming message and trims older history. Reconstructing the
stage from that history would reuse the current reply path, but it could lose
the approved plan revision or the identity of a ticket created before an
interruption. [ICY-223](https://linear.app/icyril/issue/ICY-223/traiter-les-demandes-de-correction-depuis-conversation)

## Decision

Persist the pending hotfix stage in durable state scoped to the messaging
provider, conversation, thread, and user. Record the question that is open,
the exact plan revision shown for approval, and confirmed delivery references
as they become available. Use this state to resume the workflow when a matching
reply arrives. Kestra continues to orchestrate inference and publication as
described in [ADR 0002](0002-orchestrate-conversation-inference-in-kestra.md).

## Consequences

The workflow can wait for an answer without keeping an inference running or
depending on chat history retention. Recovery can reuse confirmed references
and report an uncertain write when its outcome cannot be established. The
conversation commands must maintain the state across worker retries and keep
it consistent with published questions and replies.
