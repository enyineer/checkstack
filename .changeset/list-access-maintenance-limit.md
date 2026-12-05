---
"@checkstack/maintenance-backend": patch
---

`listMaintenances` with a `limit` now returns up to `limit` maintenances the caller can read (via the `listAccess` pre-filter hook) instead of fewer rows for team-scoped callers. The limited ordering is now deterministic (`startAt desc, id desc`) and the service accepts an `offset`.
