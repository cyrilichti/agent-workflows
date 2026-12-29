# Preserve project-owned files when updating Agent Workflows

- Source: user
- Workflow: agent-workflows

## Context

Consuming projects can keep their own skills in .agents/skills alongside skills installed by Agent Workflows. The bootstrap currently replaces that directory and the other managed directories wholesale.

## Problem

Updating Agent Workflows can delete project-owned files, including skills that Agent Workflows never installed. Updates should preserve project-owned content throughout .agents and remove files only when their ownership by Agent Workflows is known, including for installations created before ownership was tracked.
