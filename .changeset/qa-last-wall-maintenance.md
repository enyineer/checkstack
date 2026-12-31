---
"@checkstack/triage-backend-api": minor
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/auth-frontend": minor
---

The wall tile of a system in maintenance reads "In maintenance (1h left)": the triage timeline carries the end of the running window (`maintenanceEndsAt`) and the wall tile exposes it. Task actions read "View maintenance". Adds `AccessRequestHint` and `whoToAsk` to `@checkstack/auth-frontend` so a denied page can name the team managers or the administrator who can grant access.
