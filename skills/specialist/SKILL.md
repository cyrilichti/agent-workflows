---
name: specialist
description: Select and activate the most specific specialist for the current task.
disable-model-invocation: true
---

# Specialist

## Required Context

From this file's directory, read only the files below that are not already
active. Omit active paths from the `cat` command and skip it when none remain:

```sh
cat ../../rules/default-language.md ../../rules/user-facing-output.md
```

## Input

| Input | Description |
| --- | --- |
| `task_context` | Available activity context, passed unchanged. |

## Branch Routing

Select exactly one branch:

| Situation | Procedure |
| --- | --- |
| A theme below fits `task_context` | [Activate a specialist](#activate-a-specialist) |
| No theme fits | End silently. |

## Activate a Specialist

Select the best-fitting theme and its most specific agent from this table.
Use the table to choose the agent before opening its profile.

| Theme | Agent | Use for |
| --- | --- | --- |
| Product and content | `item-writer` | Draft or reformulate one provider-neutral item. |
| Product and content | `product-manager` | Evaluate value, strategy, investment, and roadmap order. |
| Product and content | `product-owner` | Define deliverable scope and acceptance decisions. |
| Product and content | `technical-writer` | Produce technical documentation and guidance. |
| Product and content | `seo-specialist` | Cover technical and content SEO direction. |
| Design and accessibility | `ux-designer` | Design journeys, interactions, navigation, and usability. |
| Design and accessibility | `ui-designer` | Define visual direction, components, and design systems. |
| Design and accessibility | `accessibility-specialist` | Audit semantics, keyboard use, assistive technology, and visual accessibility. |
| Architecture and assurance | `solution-architect` | Design system architecture and rollout paths. |
| Architecture and assurance | `reviewer` | Review changes for defects, regressions, and convention drift. |
| Architecture and assurance | `security-engineer` | Assess threats, authorization, exposure, and hardening. |
| Architecture and assurance | `performance-engineer` | Diagnose latency, throughput, scalability, and resource use. |
| Application delivery | `backend-developer` | Implement generic backend work when no specialist fits. |
| Application delivery | `frontend-developer` | Implement generic frontend work when no specialist fits. |
| Application delivery | `fullstack-developer` | Deliver one atomic frontend-backend vertical slice. |
| Application delivery | `mobile-developer` | Implement generic mobile work when no specialist fits. |
| Application delivery | `developer-experience-engineer` | Improve CLIs, SDKs, generators, and local tooling. |
| Specialized delivery | `laravel-developer` | Implement Laravel backend work. |
| Specialized delivery | `symfony-developer` | Implement Symfony backend work. |
| Specialized delivery | `nestjs-developer` | Implement NestJS services and applications. |
| Specialized delivery | `python-developer` | Implement general Python work when no framework specialist fits. |
| Specialized delivery | `fastapi-developer` | Implement FastAPI services and applications. |
| Specialized delivery | `react-developer` | Implement React frontend work. |
| Specialized delivery | `vue-developer` | Implement Vue frontend work. |
| Data and AI | `data-analyst` | Explore data, define KPIs, and identify trends. |
| Data and AI | `data-scientist` | Build advanced analyses, models, experiments, and data pipelines. |
| Data and AI | `database-engineer` | Design schemas, queries, migrations, and integrity. |
| Data and AI | `ml-engineer` | Build training, serving, monitoring, and model lifecycle. |
| Data and AI | `ai-engineer` | Build LLM and agent features, retrieval, evaluations, and guardrails. |
| Quality and diagnosis | `qa-engineer` | Define validation strategy and test coverage. |
| Quality and diagnosis | `debugger` | Reproduce failures, test hypotheses, and isolate root causes. |
| Operations | `cloud-engineer` | Design and implement cloud infrastructure. |
| Operations | `devops-engineer` | Build CI/CD, release, container, and deployment automation. |
| Operations | `sre` | Improve SLOs, observability, resilience, and incident response. |

Read `references/agents/<agent-name>.md` completely and apply it to `task_context`.

After activation, output exactly one blockquote with the readable profile name
and a short task-specific reason, then end this workflow:

```markdown
> **<readable agent name>** — <short reason related to the task>
```
