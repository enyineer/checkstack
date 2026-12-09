---
"@checkstack/catalog-frontend": patch
---

System hub tabs, overview cards and settings sections use a team-aware read gate, and the system page shows the standard access-denied page (derived from `getSystem`) instead of a page of failed queries.
