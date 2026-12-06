# Orchestrate conversation inference in Kestra

## Status

Accepted on 2026-12-01. Supersedes [Keep Kestra and Codex CLI for messaging](0001-keep-kestra-and-codex-cli-for-messaging.md).

## Scope

Consult when changing message processing in Kestra, conversation inference, queue ownership, the host bridge boundary, reply publication, or recovery of interrupted message processing.

## Context

The conversation command handled a whole user queue in one task. Keeping
selection, inference, and publication inside that command let it hold one
local lock throughout processing. Kestra could see the script call but could
only identify the message and inference by inspecting downstream logs.

## Decision

Keep Kestra, the generic host bridge, and Codex CLI. Start one processing
execution with the reference of a stored message. Kestra calls the model in a
dedicated task, and the conversation skill pulls the bounded thread context from
the project. Commands own queue state and use the messaging adapter to post
replies. Rocket.Chat remains the first adapter.

## Consequences

Kestra shows the inference and publication as distinct tasks. Intake, handoff,
and scheduled recovery use the same message reference. A durable claim carries
the queue's processing order across task boundaries. Saved replies and stable
publication IDs allow recovery after an interrupted send. Inference still
shares the bridge's existing capacity.
