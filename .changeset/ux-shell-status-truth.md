---
"@checkstack/triage-backend": patch
"@checkstack/triage-common": patch
"@checkstack/triage-frontend": patch
"@checkstack/catalog-backend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/problems-frontend": minor
"@checkstack/dashboards-frontend": patch
---

One status per system and one status vocabulary.

- An incident never improves a down system: checks fold into an incident only when it is at least as bad, and the system hub combines the triage verdict with the measured check health, so Home, the Systems list and the system page agree.
- Triage counts a source as checked for a team user holding a grant on any object of its type, so Home no longer says their own team's checks are not visible.
- Status words come from `STATUS_WORD` everywhere (Up, Degraded, Down, ...), including the Home summary strip ("21 up") and the catalog, incident and automation labels.
- A fresh install's Home says there are no systems yet and links to Systems instead of "All systems healthy"; `ProblemsList` gains `emptyVariant` ("state" or "line").
- Home's task strip uses as many columns as it has tasks and each linked task names its action ("Open the failed run").
