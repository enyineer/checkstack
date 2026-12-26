---
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": minor
"@checkstack/status-page-backend-api": minor
"@checkstack/status-page-backend": minor
---

Maintenance and status pages announce their resource lifecycle, and maintenance windows get domain hooks.

- Every committed write of a maintenance window (create, edit, timeline updates, links, close, bulk close and delete, delete, a deleted system dropped from a window) emits `core.resource.created|updated|deleted` for `maintenanceResourceTypes.maintenance`. Every committed write of a status page (create, edit, publish, unpublish, custom-domain changes, delete) emits the same events for `statusPageResourceTypes.page`.
- New public hooks `maintenance.window.started` and `maintenance.window.ended` (version 1) in `@checkstack/maintenance-common` (`maintenanceHooks`). They fire once per cluster: the status flip locks the window row, so a retried job or a second pod emits nothing. Both are registered as automation triggers `maintenance.window_started` and `maintenance.window_ended`.
- The hook `statuspage.systemReferences.announced` is renamed `statuspage.system-references.announced`; the old id is kept in `legacyIds` so queued deliveries still drain into the same consumer groups. `statuspage.page.published` gains `version` and `description`.
