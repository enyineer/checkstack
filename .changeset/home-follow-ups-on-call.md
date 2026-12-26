---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/catalog-backend": minor
---

Home's task strip now shows your follow-ups (systems you acknowledged or snoozed), upcoming maintenance and your on-call systems, in the Home scope you chose. `triage.getMyTasks` takes an optional `scope` and returns `follow_up` tasks (built in) and `on_call` tasks (contributed by the catalog from system contacts labelled "On-Call"). The catalog adds an index on `system_contacts.user_id`. The owning team already shows in each group header.
