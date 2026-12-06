# Resume hotfixes from conversation history

## Status

Accepted on 2026-12-02.

## Scope

Consult when changing how Conversation resumes hotfixes from thread history, recovers pending questions and ticket or plan references, or hands planning answers to Pick for delivery.

## Context

A hotfix can pause while the requester clarifies the project, report, or plan.
Conversation already retains what the user and agent said in each thread.
[ICY-223](https://linear.app/icyril/issue/ICY-223/traiter-les-demandes-de-correction-depuis-conversation)

## Decision

Use the existing thread history to identify the pending question and recover
the existing ticket and plan. After a planning answer, Conversation hands
the plan and answer to Pick for autonomous delivery. It returns the delivery
result in the same thread.

## Consequences

The existing workflow skills keep their normal interfaces. Conversation owns
the handoff and reports success, partial completion, or an error. If history
no longer contains the relevant references, Conversation must recover them
before continuing.
