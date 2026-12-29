---
"@checkstack/status-page-backend-api": minor
"@checkstack/incident-common": minor
"@checkstack/maintenance-common": minor
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
---

A public status page puts less load on the database, and never calls a system operational without knowing it.

- The page of one incident or maintenance, and the links between them, read only the ones that are asked for. Before, every such request read all incidents or maintenances.
- Visitors who open a page within the same 5 seconds share what was read. Editing, publishing and hiding a page still work at once.
- When incidents, maintenances or dependencies cannot be read for a moment, a system without a known problem shows **No data**, not **Operational**.
- `getIssues` names the failed sources whose issues visitors would see in `failedSourcesForVisitors`.
- `listIncidents` and `listMaintenances` accept `ids`.
- For plugin authors: a widget with a detail page can implement `resolveSurfacedIds` to answer for many ids in one read.
