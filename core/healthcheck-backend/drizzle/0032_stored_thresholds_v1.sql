-- The 0.149.0 pods of a rolling update read these rows too. They know no
-- version 2 and require the consecutive `healthy` block, so after 0025 they
-- skipped every check with stored thresholds until they were gone. Rows go back
-- to version 1; one success reads healthy, as it always did. New pods read both
-- versions and write version 1 (see `storedStateThresholds`).
UPDATE "system_health_checks"
SET "state_thresholds" = jsonb_build_object(
      'version', 1,
      'data', CASE
        WHEN "state_thresholds" -> 'data' ->> 'mode' = 'consecutive' THEN
          ("state_thresholds" -> 'data') || '{"healthy":{"minSuccessCount":1}}'::jsonb
        ELSE "state_thresholds" -> 'data'
      END)
WHERE jsonb_typeof("state_thresholds" -> 'version') = 'number'
  AND ("state_thresholds" ->> 'version')::numeric = 2;
