# Qualify the Request

Before resolving a destination, use the report and available conversation
context to establish the observed behavior, expected behavior, and urgency.
An invocation of `/hotfix` or wording such as “fix” does not establish a defect
or urgency by itself. Do not inspect code or infer a technical cause.

Select one outcome:

| Situation | Outcome |
| --- | --- |
| The observed behavior differs from the expected behavior and the report establishes urgency | Continue through Hotfix. |
| The request clearly asks for new or changed behavior, or describes a non-urgent defect | Follow [Write](../../write/SKILL.md) with the original request and supplied context as `intention`; carry any destination reference or current project name. End the Hotfix path without creating an item through it. |
| The expected behavior, existence of a defect, or urgency remains unclear | Ask one focused question about the missing distinction, prioritizing the expected behavior when intent is ambiguous. Wait for the answer without resolving a destination or creating an item. Then repeat this qualification using the original context and the answer. |

In Conversation, return a clarification as a question with `continuation: null`
and end the current turn. Use the thread to resume qualification when the
requester answers. Only the urgent-defect outcome permits the Hotfix
acknowledgment and its delivery handoffs.
