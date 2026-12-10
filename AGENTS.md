# AGENTS.md

## User-Facing Output

Read `rules/user-facing-output.md` from the repository root before routing a
request. Keep the routing decision internal from the first user-facing message.
If a progress update is needed, describe the concrete check or finding that
helps answer the request. Announce the selected specialist profile when the
fallback workflow calls for it. Treat the rule as active when a workflow lists
it under `Required Context`.

## Request Routing

1. For every user request, identify every matching route using this table:

   | Situation | Workflow |
   | --- | --- |
   | Explicit request to prepare or tear down an isolated environment, or invocation of `/sandbox` or `$sandbox` | `skills/sandbox/SKILL.md` |
   | Create or reformulate one item in natural language, or invoke `/write` or `$write` | `skills/write/SKILL.md` |
   | Frame an urgent bug report and start delivery (`/hotfix` or `$hotfix`) | `skills/hotfix/SKILL.md` |
   | Select an item, plan it, and start its implementation (`/pick` or `$pick`) | `skills/pick/SKILL.md` |
   | Create an implementation plan (`/plan` or `$plan`) | `skills/plan/SKILL.md` |
   | Decompose one oversized item into child items (`/refine` or `$refine`) | `skills/refine/SKILL.md` |
   | Take a ticket and execute its approved plan (`/work` or `$work`) | `skills/work/SKILL.md` |
   | Prepare work for review (`/ready` or `$ready`) | `skills/ready/SKILL.md` |
   | Review a pull or merge request (`/inspect` or `$inspect`) | `skills/inspect/SKILL.md` |
   | Explicitly ask to complete the pull or merge request linked to an item, or invoke `/done` or `$done` | `skills/done/SKILL.md` |
   | Record a convention the user expresses or confirms as durable for the project, or reorganize project guidelines on request | `skills/guidelines/SKILL.md` |

2. When several routes match, reduce them to one by asking with
   `templates/select-option.md`:

   ```text
   question: Which workflow do you want to use?
   options:
   - label: <matching situation>
     value: <route file>
   ```

3. When one route remains, read its target file completely and follow it.
4. When no route matches, follow `skills/specialist/SKILL.md` with:

   ```text
   task_context: available request context
   ```

   Then continue handling the original request.
