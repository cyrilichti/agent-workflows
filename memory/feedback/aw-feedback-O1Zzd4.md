# Correct standalone work command directory

- Source: agent
- Workflow: work

## Context

Executing standalone /work for ICY-297 from .agents/skills/work in import-export. Originally recorded in https://github.com/cyrilichti/import-export/pull/5.

## Problem

The procedure says to run node ../../../commands/prepare-delivery-context.ts from this file’s directory. Since the procedure is loaded through SKILL.md, that instruction is ambiguous. Running from .agents/skills/work resolves to missing repository-root commands. Running from .agents/skills/work/references succeeds. State the references directory explicitly or use repository-root command paths.
