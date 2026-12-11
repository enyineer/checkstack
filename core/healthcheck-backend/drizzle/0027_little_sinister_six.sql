ALTER TABLE "health_check_configurations" ADD COLUMN "assignment_defaults" jsonb;--> statement-breakpoint
ALTER TABLE "system_health_checks" ADD COLUMN "inherited_fields" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Check-level assignment defaults: an existing assignment INHERITS a setting
-- exactly when its stored value already means "the platform default" (no check
-- has defaults yet, so inheriting changes nothing). Every other stored value
-- stays an explicit per-system override. The rows' effective values are not
-- touched, so nothing changes for running checks. The array is written in the
-- canonical field order (thresholds, recovery, locations, environments,
-- notifications, retention). Idempotent: only rows still at the column
-- default are rewritten.
UPDATE "system_health_checks" AS s
SET "inherited_fields" = (
  SELECT coalesce(jsonb_agg(f.name ORDER BY f.pos), '[]'::jsonb)
  FROM (
    VALUES
      (1, 'thresholds', s."state_thresholds" IS NULL OR jsonb_typeof(s."state_thresholds") = 'null'),
      (2, 'recovery', s."recovery_seconds" IS NULL),
      (3, 'locations',
        s."include_local" = true AND (
          s."satellite_ids" IS NULL
          OR jsonb_typeof(s."satellite_ids") = 'null'
          OR (jsonb_typeof(s."satellite_ids") = 'array' AND jsonb_array_length(s."satellite_ids") = 0)
        )),
      (4, 'environments', s."environment_ids" IS NULL OR jsonb_typeof(s."environment_ids") = 'null'),
      (5, 'notifications', s."notification_policy" IS NULL OR jsonb_typeof(s."notification_policy") = 'null'),
      (6, 'retention', s."retention_config" IS NULL OR jsonb_typeof(s."retention_config") = 'null')
  ) AS f(pos, name, inherits)
  WHERE f.inherits
)
WHERE s."inherited_fields" = '[]'::jsonb;
