# Explore the project

## Read project memory and the backlog

1. Read the refusal index with `node <commands>/explore-refusals.ts list` before searching the tracker, repository, or web. An absent index is empty. If it cannot be read, report the error before changing any tickets.
2. Resolve the tracker destination with `resolve-item-destination.ts` and `{ "reference": "<configured destination or current project name>" }`. Prefer an explicit destination. If no single destination can be resolved, report the blocker in the run result.
3. Pass the resolved `destination` as JSON on stdin to `search-items.ts`. Use the returned titles, IDs, links, and closed flags to screen the project backlog. Read the full issue with `node <commands>/resolve-existing-item.ts <id>` only when a plausible title leaves doubt about whether it covers the same outcome. If the title list or a needed detail is unavailable, report the blocker before creating a potentially duplicate ticket.

`<commands>` is the installed commands directory adjacent to `skills/`. Follow the shared command failure recovery rules after a partial run.

## Check candidates

Check the current code, tests, and documented behavior where applicable. Drop work already implemented and match past refusals by intended outcome and scope, including paraphrases. Keep ideas with a materially different outcome, even in the same part of the product. A closed proposal explicitly refused by the user stays closed during exploration.

When an open ticket already covers the work, keep its title and description and append only material new evidence through `save-item.ts` in `update` mode. Read its current body before editing, even if its title was conclusive. Skip unchanged evidence. An enrichment uses the existing ticket and does not count towards either new-ticket bound. Treat closed tickets as evidence of prior work or decisions and verify their relevance against the current code and refusal index.
