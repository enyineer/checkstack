---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": minor
---

Incident and maintenance procedures now declare AI exposure. The existing hand-authored tools are referenced with `coveredBy`; the rest (system/bulk reads, `editUpdate`, `updateLink`, bulk resolve/close, bulk delete as destructive) are exposed as tools, and the mention-plumbing `resolve*Refs` procedures are excluded. `listIncidents` and `listMaintenances` gained optional `query` (case-insensitive title ILIKE in SQL) and `limit` (SQL `ORDER BY ... LIMIT`) inputs, backwards compatible; searches bypass the shared list cache.
