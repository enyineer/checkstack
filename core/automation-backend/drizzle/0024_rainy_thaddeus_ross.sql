ALTER TABLE "automation_runs" ADD COLUMN "system_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- Runs from before this column: the systems of the stored subject and those the
-- trigger data names (`systemId`, or `systemIds` of incidents and maintenances).
-- Runs whose context key is the system are found by that key as before.
UPDATE "automation_runs" AS r SET "system_ids" = found.ids
FROM (
  SELECT runs."id", array_agg(DISTINCT named.value #>> '{}') AS ids
  FROM "automation_runs" AS runs
  CROSS JOIN LATERAL (
    SELECT jsonb_path_query(COALESCE(runs."subject", '{}'::jsonb), '$.systems[*]') AS value
    UNION ALL
    SELECT jsonb_path_query(runs."trigger_payload", '$.systemId')
    UNION ALL
    SELECT jsonb_path_query(runs."trigger_payload", '$.systemIds[*]')
  ) AS named
  WHERE jsonb_typeof(named.value) = 'string' AND named.value #>> '{}' <> ''
  GROUP BY runs."id"
) AS found
WHERE r."id" = found."id";
--> statement-breakpoint
CREATE INDEX "automation_run_steps_failed_idx" ON "automation_run_steps" USING btree ("run_id") WHERE "automation_run_steps"."status" = 'failed';--> statement-breakpoint
CREATE INDEX "automation_runs_system_ids_idx" ON "automation_runs" USING gin ("system_ids");