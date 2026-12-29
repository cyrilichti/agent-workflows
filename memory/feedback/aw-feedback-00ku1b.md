# Keep previews on the latest pull request head

- Source: user
- Workflow: preview

## Context

In Import Export, the preview for ICY-307 opened on the head of PR #13. A follow-up commit simplified the publication fees section and was pushed to the same pull request. The open preview still showed the earlier version.

## Problem

A running preview stays pinned to its initial commit, so reloading after a follow-up push still shows stale content. Start previews at the latest pull request head and keep the open preview current at the same URL as new commits reach that head.
