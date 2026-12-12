---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Add `auth.myAccessibleTypes` (`{ action?: "read" | "manage", objectGrantsOnly?: boolean }`): the resource types the caller holds team grants on at a level, used by the `recordScoped` surface gate. `auth.myManageableTypes` keeps its v1 shape (no input). API snapshots for auth, dashboards and triage are regenerated.
