# Hotfix Complete

## Outcome

Qualify the request before destination lookup. For an urgent defect, one
concise item is created directly from the report through the
configured item provider and continues to `/pick` for the item recap and plan
approval.

## Terminal Outcomes

- Redirected: a clear enhancement or non-urgent defect is passed to `/write`
  with the original context, without creating an item through Hotfix.
- Awaiting clarification: one focused question is asked before destination
  lookup or item creation; qualification resumes with the answer.
- Continued: `agent-shaped` application is confirmed, the `hotfix` label result
  is reported, and the saved item ID is passed to `/pick` for official resolution
  and eligibility checking. A failed `hotfix` label does not block the handoff.
- Saved but stopped: report the saved item and the exact failed operation; do
  not invoke `/pick`.
- Stopped without saving: report no successful save.
