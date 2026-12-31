---
"@checkstack/backend-api": minor
"@checkstack/incident-common": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-common": patch
"@checkstack/maintenance-backend": patch
---

Keep team-private incidents and maintenances out of every per-system read. `getIncidentsForSystem`, `getBulkIncidentsForSystems`, `getMaintenancesForSystem`, `getBulkMaintenancesForSystems`, the system hub's situation and activity, and the published status page widgets (list and detail) now drop a private incident or maintenance the caller cannot read. Before, the system gate let any reader of an attached system, anonymous visitors of the public endpoints included, receive it in full.

`@checkstack/backend-api` adds `filterReadableObjectIds`, `keepReadableObjects` and `keepReadableObjectsByKey`: batched, fail-closed filters with the same decision as the `{ by: "id" }` gate, for objects reached through another gate.
