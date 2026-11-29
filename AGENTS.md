# AGENTS.md

## Request Routing

1. For every user request, identify every matching route using this table:

   | Situation | Workflow |
   | --- | --- |
   | Explicit request to prepare or tear down an isolated environment, or invocation of `/sandbox` or `$sandbox` | `skills/sandbox/SKILL.md` |
   | Create or reformulate one item (`/write` or `$write`) | `skills/write/SKILL.md` |
   | Frame an urgent bug report and start delivery (`/hotfix` or `$hotfix`) | `skills/hotfix/SKILL.md` |
   | Select an item, plan it, and start its implementation (`/pick` or `$pick`) | `skills/pick/SKILL.md` |
   | Create an implementation plan (`/plan` or `$plan`) | `skills/plan/SKILL.md` |
   | Decompose one oversized item into child items (`/refine` or `$refine`) | `skills/refine/SKILL.md` |
   | Execute a ticket's approved plan when explicitly requested, or on invocation of `/work` or `$work`. The ticket is the standalone input. | `skills/work/SKILL.md` |
   | Prepare work for review (`/ready` or `$ready`) | `workflows/ready.md` |
   | Review a pull or merge request (`/inspect` or `$inspect`) | `workflows/inspect.md` |
   | Complete a pull or merge request (`/done` or `$done`) | `workflows/done.md` |

2. When several routes match, reduce them to one by asking with
   `templates/select-option.md`:

   ```text
   question: Which workflow do you want to use?
   options:
   - label: <matching situation>
     value: <route file>
   ```

3. When one route remains, read its target file completely and follow it.
4. When no route matches, follow `workflows/specialist.md` with:

   ```text
   task_context: available request context
   ```

   Then continue handling the original request.
