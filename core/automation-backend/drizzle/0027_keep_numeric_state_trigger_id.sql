-- A trigger without an id goes by one derived from its event. Migration 0020
-- renamed the event `automation.numeric_state` to `healthcheck.numeric_state`,
-- so such a trigger went from `automation_numeric_state` to
-- `healthcheck_numeric_state`. An automation that still refers to the former id
-- (and nowhere to the new one) gets it as the explicit id of that trigger.
-- `migration/moved-trigger-ids.ts` applies the same rule to GitOps files.
UPDATE "automations"
SET "definition" = jsonb_set("definition", '{triggers}', (
  SELECT jsonb_agg(
    CASE WHEN t.value->>'event' = 'healthcheck.numeric_state' AND t.value->>'id' IS NULL
      THEN t.value || '{"id": "automation_numeric_state"}'::jsonb
      ELSE t.value END
    ORDER BY t.position)
  FROM jsonb_array_elements("definition"->'triggers') WITH ORDINALITY AS t(value, position)
))
WHERE strpos("definition"::text, 'automation_numeric_state') > 0
  AND strpos("definition"::text, 'healthcheck_numeric_state') = 0
  AND jsonb_typeof("definition"->'triggers') = 'array'
  AND "definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && !exists(@.id))'
  AND NOT "definition" @? '$.triggers[*] ? (@.id == "automation_numeric_state")';
--> statement-breakpoint
-- Pending `for` timers and counted `window` events belong to a trigger by its
-- id: give them the one the trigger goes by now. A timer stays as it is when
-- the trigger already has one for the same context.
UPDATE "automation_dwell_timers" AS d SET "trigger_id" = 'automation_numeric_state'
FROM "automations" AS a
WHERE a."id" = d."automation_id"
  AND d."trigger_id" = 'healthcheck_numeric_state'
  AND d."event_id" = 'healthcheck.numeric_state'
  AND a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && @.id == "automation_numeric_state")'
  AND NOT a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && (!exists(@.id) || @.id == "healthcheck_numeric_state"))'
  AND NOT EXISTS (
    SELECT 1 FROM "automation_dwell_timers" AS o
    WHERE o."automation_id" = d."automation_id"
      AND o."trigger_id" = 'automation_numeric_state'
      AND o."context_key" IS NOT DISTINCT FROM d."context_key"
  );
--> statement-breakpoint
UPDATE "automation_dwell_timers" AS d SET "trigger_id" = 'healthcheck_numeric_state'
FROM "automations" AS a
WHERE a."id" = d."automation_id"
  AND d."trigger_id" = 'automation_numeric_state'
  AND d."event_id" = 'healthcheck.numeric_state'
  AND a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && !exists(@.id))'
  AND NOT a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && @.id == "automation_numeric_state")'
  AND NOT EXISTS (
    SELECT 1 FROM "automation_dwell_timers" AS o
    WHERE o."automation_id" = d."automation_id"
      AND o."trigger_id" = 'healthcheck_numeric_state'
      AND o."context_key" IS NOT DISTINCT FROM d."context_key"
  );
--> statement-breakpoint
UPDATE "automation_window_events" AS w SET "trigger_id" = 'automation_numeric_state'
FROM "automations" AS a
WHERE a."id" = w."automation_id"
  AND w."trigger_id" = 'healthcheck_numeric_state'
  AND w."event_id" = 'healthcheck.numeric_state'
  AND a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && @.id == "automation_numeric_state")'
  AND NOT a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && (!exists(@.id) || @.id == "healthcheck_numeric_state"))';
--> statement-breakpoint
UPDATE "automation_window_events" AS w SET "trigger_id" = 'healthcheck_numeric_state'
FROM "automations" AS a
WHERE a."id" = w."automation_id"
  AND w."trigger_id" = 'automation_numeric_state'
  AND w."event_id" = 'healthcheck.numeric_state'
  AND a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && !exists(@.id))'
  AND NOT a."definition" @? '$.triggers[*] ? (@.event == "healthcheck.numeric_state" && @.id == "automation_numeric_state")';
