---
"@checkstack/maintenance-backend": patch
---

The maintenance embed widgets (`maintenance.forEntity`, `maintenance.upcomingHome`, `maintenance.overview`) no longer derive a window's status from the clock themselves; they list the windows by the effective status `getBulkMaintenancesForSystems` already returns (`effective-status.ts`), so there is one source of truth. The widget-local `effectiveMaintenanceStatus` export is removed.
