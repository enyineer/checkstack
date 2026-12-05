---
"@checkstack/incident-backend": patch
---

`listIncidents` with a `limit` now returns up to `limit` incidents the caller can read (via the `listAccess` pre-filter hook) instead of fewer rows for team-scoped callers. The limited ordering is now deterministic (`createdAt desc, id desc`) and the service accepts an `offset`.
