# Version lookup

## Steps

### 1. Read the Version Information

Use local Git in the selected checkout. For its current status:

```sh
git --no-optional-locks status --short --branch
```

For remote information, use a compatible read command. For an open pull or
merge request:

```sh
node "<commands>/resolve-request.ts" <<'JSON'
{"request_id":<request number>}
JSON
```

### 2. Use the Provider CLI When Needed

When no read command covers the request, resolve the configured provider:

```sh
node --input-type=module <<'JS'
import { requireVersionProvider } from "./<commands>/resolve-item-provider.ts";
console.log(requireVersionProvider("agent-workflows.yaml"));
JS
```

Use `gh` for `github` or `glab` for `gitlab`. If resolution fails, report
the reason.
