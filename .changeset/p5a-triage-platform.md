---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
---

Add the triage platform plugin, which owns "what needs attention right now" across every system. `triage.getIssues` returns current issues grouped by system (worst first) with totals, scope (`starred` / `teams` / `all`), and the checked, inaccessible and failed sources; `triage.getIssueCount` feeds the navigation badge and favicon; `triage.getMyTasks` lists per-principal tasks; `acknowledgeSystem` / `unacknowledgeSystem` / `snoozeSystem` / `unsnoozeSystem` store per-system acknowledgements (cleared on escalation) and per-user snoozes. Domain plugins contribute through `triageIssuesExtensionPoint`, `triageTasksExtensionPoint` and `triageScopeExtensionPoint`; triage imports no domain plugin. `getIssues` is projected as the core `system.issues` AI tool. Contributor helpers: `withTriageNotify`, `filterAccessibleIds`, `createLinkedStreamTriageSource`.

State and scale: issues are derived on read from each contributor's own Postgres tables and cached on the shared platform cache (`source:<id>`, 15 s TTL, evicted when the owning plugin broadcasts its change signal), so every pod reads the same answer with a distributed cache backend. Acknowledgements and snoozes live only in triage's own tables (no duplicate writer); expired rows are cleaned lazily on read. The change-notifier debounce is per pod, which only affects when `TRIAGE_ISSUES_CHANGED` is broadcast, not the data.
