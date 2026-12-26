-- The run scope used to expose the trigger's event id twice: `trigger.event`
-- (canonical, what the editor and templates offer) and `trigger.eventId` (a
-- back-compat alias of the former internal key). The alias is removed, so
-- rewrite every stored reference to the canonical key first:
--
--   1. saved automation definitions (templates, conditions, scripts),
--   2. the wait configs of runs waiting on a trigger (copied conditions),
--   3. the persisted scope snapshots of active / waiting runs (the scope
--      object itself carries an `eventId` key next to `event`).
--
-- Only a whole `trigger.eventId` / `trigger['eventId']` / `trigger["eventId"]`
-- reference is rewritten (not `trigger.eventIdX`, not `mytrigger.eventId`).
-- Idempotent: a re-run matches no row.
UPDATE "automations"
SET "definition" = regexp_replace(
  regexp_replace(
    regexp_replace(
      "definition"::text,
      '(?<![A-Za-z0-9_$])trigger\.eventId(?![A-Za-z0-9_$])',
      'trigger.event',
      'g'
    ),
    'trigger\[''eventId''\]',
    'trigger[''event'']',
    'g'
  ),
  'trigger\[\\"eventId\\"\]',
  'trigger[\\"event\\"]',
  'g'
)::jsonb
WHERE "definition"::text ~ 'trigger(\.eventId(?![A-Za-z0-9_$])|\[''eventId''\]|\[\\"eventId\\"\])';
--> statement-breakpoint
UPDATE "automation_wait_locks"
SET "wait_config" = regexp_replace(
  regexp_replace(
    regexp_replace(
      "wait_config"::text,
      '(?<![A-Za-z0-9_$])trigger\.eventId(?![A-Za-z0-9_$])',
      'trigger.event',
      'g'
    ),
    'trigger\[''eventId''\]',
    'trigger[''event'']',
    'g'
  ),
  'trigger\[\\"eventId\\"\]',
  'trigger[\\"event\\"]',
  'g'
)::jsonb
WHERE "wait_config" IS NOT NULL
  AND "wait_config"::text ~ 'trigger(\.eventId(?![A-Za-z0-9_$])|\[''eventId''\]|\[\\"eventId\\"\])';
--> statement-breakpoint
UPDATE "automation_run_state"
SET "scope_snapshot" = jsonb_set(
  "scope_snapshot",
  '{trigger,event}',
  COALESCE(
    "scope_snapshot" -> 'trigger' -> 'event',
    "scope_snapshot" -> 'trigger' -> 'eventId'
  )
) #- '{trigger,eventId}'
WHERE jsonb_typeof("scope_snapshot" -> 'trigger') = 'object'
  AND ("scope_snapshot" -> 'trigger') ? 'eventId';
