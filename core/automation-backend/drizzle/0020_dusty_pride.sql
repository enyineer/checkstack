ALTER TABLE "automation_artifacts" ADD COLUMN "schema_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
-- The platform no longer ships a health-specific trigger: `automation.numeric_state`
-- is contributed by the health-check plugin as `healthcheck.numeric_state`
-- (same payload, same config; the former id stays an alias on the trigger).
-- Rewrite every persisted reference to the canonical id. Idempotent: a re-run
-- matches no row. (Artifact rows keep schema_version = 1 via the column default.)
UPDATE "automations"
SET "definition" = replace("definition"::text, 'automation.numeric_state', 'healthcheck.numeric_state')::jsonb
WHERE "definition"::text LIKE '%automation.numeric_state%';
--> statement-breakpoint
UPDATE "automation_runs" SET "trigger_event_id" = 'healthcheck.numeric_state'
WHERE "trigger_event_id" = 'automation.numeric_state';
--> statement-breakpoint
UPDATE "automation_wait_locks" SET "event_id" = 'healthcheck.numeric_state'
WHERE "event_id" = 'automation.numeric_state';
--> statement-breakpoint
UPDATE "automation_wait_locks"
SET "wait_config" = replace("wait_config"::text, 'automation.numeric_state', 'healthcheck.numeric_state')::jsonb
WHERE "wait_config" IS NOT NULL AND "wait_config"::text LIKE '%automation.numeric_state%';
--> statement-breakpoint
UPDATE "automation_dwell_timers" SET "event_id" = 'healthcheck.numeric_state'
WHERE "event_id" = 'automation.numeric_state';
--> statement-breakpoint
UPDATE "automation_window_events" SET "event_id" = 'healthcheck.numeric_state'
WHERE "event_id" = 'automation.numeric_state';
--> statement-breakpoint
UPDATE "automation_run_state"
SET "scope_snapshot" = replace("scope_snapshot"::text, 'automation.numeric_state', 'healthcheck.numeric_state')::jsonb
WHERE "scope_snapshot"::text LIKE '%automation.numeric_state%';
