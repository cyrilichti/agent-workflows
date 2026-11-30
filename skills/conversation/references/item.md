# Item lookup

## Steps

### 1. Read the Item

Select the checkout using steps 1 and 2 of [Checkout selection](checkout.md).
Use a compatible read command. For an ID or native URL:

```sh
node "<commands>/resolve-existing-item.ts" "<item>"
```

For a title or search phrase:

```sh
node "<commands>/resolve-existing-item.ts" --query "<item>"
```

### 2. Use the Provider CLI When Needed

When no read command covers the request, resolve the configured provider:

```sh
node --input-type=module <<'JS'
import { resolveItemProvider } from "./<commands>/resolve-item-provider.ts";
console.log(resolveItemProvider("agent-workflows.yaml") ?? "");
JS
```

Use read-only operations in `clickup-cli` for `clickup` or `linear` for
`linear`. If neither is configured, report that the item provider is
unavailable.
