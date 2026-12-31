---
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
---

Fix `listIncidents` and `listMaintenances` returning an empty page for resolved incidents / completed maintenances even when `includeResolved` / `includeCompleted` was set. The page rows were reloaded by id with the service's default "hide finished" filter, which dropped them again. This also left resolved incidents out of the `#` mention picker.
