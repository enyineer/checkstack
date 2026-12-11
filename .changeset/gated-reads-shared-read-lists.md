---
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/dashboard-frontend": minor
"@checkstack/tips-frontend": minor
---

Export the procedures shared components read, for a slot filler's `reads` / `optionalReads`: `resourceManagedByReads`, `teamOwnershipPickerReads`, `resourceNamesReads` (auth-frontend), `systemBadgeDataReads` (dashboard-frontend) and `tipReads` (tips-frontend). auth-common exports `ACCESS_FACT_PROCEDURES`, the reads the access machinery makes ungated. A guest is refused every signed-in-only procedure, and a procedure without an access rule no longer makes the access check throw.
