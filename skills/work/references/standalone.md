# Work Standalone

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |
| `sandbox_context` | Optional exact context returned by `/sandbox` preparation in this conversation. |

## Steps

When no `sandbox_context` is supplied, use the caller's current checkout.

### 1. Prepare the Context

Run from the directory containing `standalone.md`. For an ID or native URL:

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
