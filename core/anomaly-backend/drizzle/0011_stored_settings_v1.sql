-- The 0.149.0 pods of a rolling update read these rows too and cannot read
-- version 2: they then detected with the defaults, so a check with detection or
-- notifications switched off alerted anyway. Every level goes back to its band
-- multiplier and the records to version 1. New pods read both versions and write
-- version 1 (see `storedAnomalySettings`). `drizzle/commit-together.json` commits
-- this with 0010, so nobody sees the version 2 rows in between.
UPDATE "anomaly_configurations" AS c
SET "config" = jsonb_build_object(
      'version', 1,
      'data', (c."config" -> 'data')
        || CASE
          WHEN jsonb_typeof(c."config" -> 'data' -> 'fieldOverrides') = 'object' THEN
            jsonb_build_object('fieldOverrides', (
              SELECT COALESCE(jsonb_object_agg(o.key,
                CASE
                  WHEN jsonb_typeof(o.value -> 'sensitivity') = 'string' THEN
                    jsonb_set(o.value, '{sensitivity}', to_jsonb(CASE (o.value ->> 'sensitivity')
                    WHEN 'very-high' THEN 0.5
                    WHEN 'high' THEN 0.7
                    WHEN 'normal' THEN 1
                    WHEN 'reduced' THEN 1.5
                    WHEN 'low' THEN 2
                    WHEN 'very-low' THEN 2.5
                    ELSE 3
                  END))
                  ELSE o.value
                END), '{}'::jsonb)
              FROM jsonb_each(c."config" -> 'data' -> 'fieldOverrides') AS o
            ))
          ELSE '{}'::jsonb
        END
    )
WHERE jsonb_typeof(c."config" -> 'version') = 'number'
  AND (c."config" ->> 'version')::numeric = 2;
--> statement-breakpoint
UPDATE "anomaly_assignments" AS c
SET "config" = jsonb_build_object(
      'version', 1,
      'data', (c."config" -> 'data')
        || CASE
          WHEN jsonb_typeof(c."config" -> 'data' -> 'fieldOverrides') = 'object' THEN
            jsonb_build_object('fieldOverrides', (
              SELECT COALESCE(jsonb_object_agg(o.key,
                CASE
                  WHEN jsonb_typeof(o.value -> 'sensitivity') = 'string' THEN
                    jsonb_set(o.value, '{sensitivity}', to_jsonb(CASE (o.value ->> 'sensitivity')
                    WHEN 'very-high' THEN 0.5
                    WHEN 'high' THEN 0.7
                    WHEN 'normal' THEN 1
                    WHEN 'reduced' THEN 1.5
                    WHEN 'low' THEN 2
                    WHEN 'very-low' THEN 2.5
                    ELSE 3
                  END))
                  ELSE o.value
                END), '{}'::jsonb)
              FROM jsonb_each(c."config" -> 'data' -> 'fieldOverrides') AS o
            ))
          ELSE '{}'::jsonb
        END
        || CASE
          WHEN jsonb_typeof(c."config" -> 'data' -> 'sensitivity') = 'string' THEN
            jsonb_build_object('sensitivity', CASE (c."config" -> 'data' ->> 'sensitivity')
                    WHEN 'very-high' THEN 0.5
                    WHEN 'high' THEN 0.7
                    WHEN 'normal' THEN 1
                    WHEN 'reduced' THEN 1.5
                    WHEN 'low' THEN 2
                    WHEN 'very-low' THEN 2.5
                    ELSE 3
                  END)
          ELSE '{}'::jsonb
        END
    )
WHERE jsonb_typeof(c."config" -> 'version') = 'number'
  AND (c."config" ->> 'version')::numeric = 2;
