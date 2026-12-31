-- `automation.problem_closed` was renamed `automation.problem_resolved` (it
-- matches the incident wording; the problems hook is `problems.problem.resolved`).
-- Rewrite every persisted reference to the canonical id, in the same places
-- migration 0020 rewrote a moved trigger id. Idempotent: a re-run matches no
-- row. The trigger keeps `problem_closed` as an alias, so a GitOps file that
-- still names the old id resolves.
UPDATE "automations"
SET "definition" = replace("definition"::text, 'automation.problem_closed', 'automation.problem_resolved')::jsonb
WHERE "definition"::text LIKE '%automation.problem_closed%';
--> statement-breakpoint
UPDATE "automation_runs" SET "trigger_event_id" = 'automation.problem_resolved'
WHERE "trigger_event_id" = 'automation.problem_closed';
--> statement-breakpoint
UPDATE "automation_runs" SET "trigger_id" = 'automation.problem_resolved'
WHERE "trigger_id" = 'automation.problem_closed';
--> statement-breakpoint
UPDATE "automation_wait_locks" SET "event_id" = 'automation.problem_resolved'
WHERE "event_id" = 'automation.problem_closed';
--> statement-breakpoint
UPDATE "automation_wait_locks"
SET "wait_config" = replace("wait_config"::text, 'automation.problem_closed', 'automation.problem_resolved')::jsonb
WHERE "wait_config" IS NOT NULL AND "wait_config"::text LIKE '%automation.problem_closed%';
--> statement-breakpoint
UPDATE "automation_dwell_timers" SET "event_id" = 'automation.problem_resolved'
WHERE "event_id" = 'automation.problem_closed';
--> statement-breakpoint
UPDATE "automation_window_events" SET "event_id" = 'automation.problem_resolved'
WHERE "event_id" = 'automation.problem_closed';
--> statement-breakpoint
UPDATE "automation_run_state"
SET "scope_snapshot" = replace("scope_snapshot"::text, 'automation.problem_closed', 'automation.problem_resolved')::jsonb
WHERE "scope_snapshot"::text LIKE '%automation.problem_closed%';
