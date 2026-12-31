---
"@checkstack/maintenance-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/anomaly-backend": patch
---

Hide team-private objects from every per-system read. `maintenance.getMaintenanceWindowsForRange` returned team-private maintenances (with title and description, completed history included) to any reader of the system and to anonymous callers; it now filters them like its sibling reads. The same leak is fixed in `slo.getObjectivesForSystem`, `slo.getBulkObjectivesForSystems`, the SLO system hub panel (team-private SLOs), `healthcheck.listSystemChecks` (`getSystemConfigurations`, team-private checks) and `anomaly.getAnomalyAssignmentConfig` (the override of a team-private check now reads as `null`). `slo.getAchievements` follows the system's readability like `getRecentMilestones`.
