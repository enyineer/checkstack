---
"@checkstack/maintenance-backend": patch
---

`maintenance.clear_system` now produces its own `maintenance.cleared_windows` artifact (`{ systemId, closedMaintenanceIds }`) instead of declaring `maintenance.window`, whose schema its result never matched. Reference it as `artifacts.<id>.cleared_windows`; stored references and artifacts are migrated automatically.
