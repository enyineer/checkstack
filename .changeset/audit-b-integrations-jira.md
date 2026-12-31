---
"@checkstack/integration-jira-backend": patch
---

Jira automations see every issue and find the right tickets.

- The Jira triggers keep working after a mass edit or import of 500 or more issues within a few minutes.
- In a large project, Checkstack now remembers the 2,000 most recently updated issues when it starts watching, instead of the oldest ones, so the first change of an active issue is reported.
- Reading the changed issues ends after 300 result pages, or when Jira answers with the same page again, and continues in the next minute.
- Moving an issue to another project resolves the incident that mirrors it.
- A query with its own `ORDER BY` works in "Search Jira issues".
- Field mappings can use every field of the create screen, also in projects with more than 50 fields.
- The templates "AI triage and file Jira bug" and "Close Jira ticket on recovery" find a ticket that is still in "To do", so a system no longer gets a second bug. In an automation you already created from one of them, clear the status category of the search step and enter `statusCategory != Done` as JQL.
