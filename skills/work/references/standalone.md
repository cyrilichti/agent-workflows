# Work Standalone

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |
| `sandbox_context` | Optional exact context returned by `/sandbox` preparation in this conversation. |

## Steps

Use the caller's current checkout for standalone work. If `sandbox_context` is
supplied, use its worktree for the project. If the caller requests isolation
without a context, prepare it with [Sandbox](../../sandbox/SKILL.md) and use
the returned worktree and context.

### 1. Prepare the Context

Run from this file's directory. For an ID or native URL:

```sh
node ../../../commands/prepare-delivery-context.ts "<item>"
```

For a title or search phrase:

```sh
node ../../../commands/prepare-delivery-context.ts --query "<item>"
```

On success, attach the exact `sandbox_context` to `delivery_context` when it
was supplied.

### 2. Execute the Plan

On success, follow `[Execute](execute.md)` with:

```text
plan: result.delivery_context.plan
item: result.delivery_context.item
delivery_context: result.delivery_context
work_mode: result.work_mode
```
