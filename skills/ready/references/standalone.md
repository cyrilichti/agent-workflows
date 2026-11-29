# Ready Standalone

## Input

| Input | Description |
| --- | --- |
| `item` | Required item ID, native URL, title, or search phrase. |

## Steps

### 1. Prepare the Context

Run from this file's directory. For an ID or native URL:

```sh
node ../../../commands/prepare-delivery-context.ts --require-linked-request "<item>"
```

For a title or search phrase:

```sh
node ../../../commands/prepare-delivery-context.ts --require-linked-request --query "<item>"
```

### 2. Promote the Request

On success, follow [Execute](execute.md) with:

```text
delivery_context: result.delivery_context
```
