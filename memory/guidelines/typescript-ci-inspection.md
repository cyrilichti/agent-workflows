# TypeScript CI during inspection

When inspecting a pull or merge request in this project, check the TypeScript
step in the CI run for the exact request revision under review. On GitHub, open
the `Check TypeScript strictly` step inside the `Run tests` job defined in
[`.github/workflows/deploy-docs.yml`](../../.github/workflows/deploy-docs.yml).
The job status alone does not identify which step failed.

If the TypeScript step fails, read its diagnostics and report the exact error
and affected file and line when available. Treat a confirmed TypeScript error
introduced by the request as a blocking finding. If the check is pending,
skipped, missing, or inaccessible, report that state explicitly.

Source: project convention stated by the user on 2026-12-06.
