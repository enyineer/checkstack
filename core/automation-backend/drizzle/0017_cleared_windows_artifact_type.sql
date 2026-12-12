-- `maintenance.clear_system` used to declare the `maintenance.window` artifact
-- type while returning `{ systemId, closedMaintenanceIds }`, a shape that type
-- rejects. It now produces its own `maintenance.cleared_windows` type (produced
-- artifacts are validated against their type). Re-type the rows it already
-- recorded, recognisable by the `closedMaintenanceIds` field no window
-- artifact has, so earlier-run seeding finds them under the new local name
-- (`artifacts.<id>.cleared_windows`). Idempotent: a re-run matches no row.
UPDATE "automation_artifacts"
SET "artifact_type" = 'maintenance.cleared_windows'
WHERE "artifact_type" = 'maintenance.window'
  AND ("data" -> 'closedMaintenanceIds') IS NOT NULL;
