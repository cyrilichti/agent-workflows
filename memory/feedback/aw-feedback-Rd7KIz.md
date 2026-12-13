# Standalone /work created an unrequested worktree

- Source: user
- Workflow: work

## Context

While starting ICY-266, the main checkout was clean and on another delivery branch. The agent assumed that branch needed to stay active, initialized the ticket in a temporary worktree, then moved the ticket branch into the original checkout after the user questioned the choice.

## Problem

The user expected standalone /work to use the current checkout and its normal branch transition. The unexpected worktree hid the branch change from that checkout and required clarification. The first correction should have triggered feedback immediately, without a separate prompt from the user.
