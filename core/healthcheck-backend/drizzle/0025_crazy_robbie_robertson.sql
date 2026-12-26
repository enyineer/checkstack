ALTER TABLE "system_health_checks" ADD COLUMN "recovery_seconds" integer;
--> statement-breakpoint
-- "Healthy after N consecutive successes" (stateThresholds.healthy.minSuccessCount)
-- never took effect: one passing run always read healthy. Its intent now
-- applies as the problem's recovery time: N successes are (N - 1) further
-- intervals of staying healthy. Clamped to the custom range (1 min .. 24 h).
-- N <= 1 (the default) stays NULL = Automatic.
UPDATE "system_health_checks" AS a
SET "recovery_seconds" = GREATEST(60, LEAST(86400,
      (floor((a."state_thresholds" -> 'data' -> 'healthy' ->> 'minSuccessCount')::numeric)::int - 1) * c."interval_seconds"))
FROM "health_check_configurations" AS c
WHERE c."id" = a."configuration_id"
  AND a."state_thresholds" -> 'data' ->> 'mode' = 'consecutive'
  AND jsonb_typeof(a."state_thresholds" -> 'data' -> 'healthy' -> 'minSuccessCount') = 'number'
  AND (a."state_thresholds" -> 'data' -> 'healthy' ->> 'minSuccessCount')::numeric >= 2;
--> statement-breakpoint
-- Stored thresholds move to version 2, which no longer carries `healthy`
-- (the Versioned v1 -> v2 step does the same on read for any straggler).
UPDATE "system_health_checks"
SET "state_thresholds" = jsonb_build_object(
      'version', 2,
      'data', ("state_thresholds" -> 'data') - 'healthy',
      'originalVersion', COALESCE("state_thresholds" -> 'originalVersion', "state_thresholds" -> 'version'),
      'migratedAt', to_jsonb(now())
    )
WHERE "state_thresholds" IS NOT NULL
  AND jsonb_typeof("state_thresholds" -> 'version') = 'number'
  AND ("state_thresholds" ->> 'version')::numeric = 1;
