# AGENTS.md

## Rules

Read these files before routing the request.

- `rules/user-facing-output.md`
- `rules/feedback.md`

## Request Routing

1. For every user request, identify every matching route using this table:

   | Situation | Workflow |
   | --- | --- |
   | Explicit request to prepare or tear down an isolated environment, or invocation of `/sandbox` or `$sandbox` | `skills/sandbox/SKILL.md` |
   | Create or reformulate one item in natural language, or invoke `/write` or `$write` | `skills/write/SKILL.md` |
   | Explore a project for useful next work, give feedback on a proposal, or invoke `/explore` or `$explore` | `skills/explore/SKILL.md` |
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
