# Work Standalone

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |
| `sandbox_context` | Optional exact context returned by `/sandbox` preparation in this conversation. |

## Steps

### 1. Select the Working Checkout

Use the caller's current checkout for standalone work, including when it is
clean and on another branch. Run the existing new or resumed branch transition
in that checkout; do not create a worktree to avoid switching its branch.
Preserve the commands' existing checks for local changes.

When `sandbox_context` is supplied, use its repository `worktree` mapping as
the working checkout and carry the context unchanged. When the caller explicitly
requests isolation without a context, prepare it with `../../sandbox/SKILL.md`
and use the returned checkout and context. Otherwise, keep the current checkout.

Run the following preparation and the Execute procedure using the commands
installed in the selected checkout.

### 2. Prepare the Context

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

### 3. Execute the Plan

On success, follow `[Execute](execute.md)` with:

```text
plan: result.delivery_context.plan
item: result.delivery_context.item
delivery_context: result.delivery_context
work_mode: result.work_mode
```
