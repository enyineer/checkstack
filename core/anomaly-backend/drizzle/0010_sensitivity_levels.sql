-- Anomaly sensitivity becomes a labelled level instead of a free band
-- multiplier (a 0.5 .. 3 slider). Every stored multiplier moves to the nearest
-- level of the scale (very-high 0.5, high 0.7, normal 1, reduced 1.5, low 2,
-- very-low 2.5, minimal 3; midpoints round to the wider band), the same
-- mapping as `sensitivityFromMultiplier` in @checkstack/anomaly-common, and
-- the stored records move to version 2. Records already at version 2, and
-- overrides without a numeric sensitivity, are left as they are.
--
-- Template settings: { version, data: { ..., fieldOverrides: { <path>: { sensitivity } } } }
UPDATE "anomaly_configurations" AS c
SET "config" = jsonb_build_object(
      'version', 2,
      'data', CASE
        WHEN jsonb_typeof(c."config" -> 'data' -> 'fieldOverrides') = 'object' THEN
          jsonb_set(c."config" -> 'data', '{fieldOverrides}', (
            SELECT COALESCE(jsonb_object_agg(o.key,
              CASE
                WHEN jsonb_typeof(o.value -> 'sensitivity') = 'number' THEN
                  jsonb_set(o.value, '{sensitivity}', to_jsonb(CASE
                    WHEN (o.value ->> 'sensitivity')::numeric < 0.6 THEN 'very-high'
                    WHEN (o.value ->> 'sensitivity')::numeric < 0.85 THEN 'high'
                    WHEN (o.value ->> 'sensitivity')::numeric < 1.25 THEN 'normal'
                    WHEN (o.value ->> 'sensitivity')::numeric < 1.75 THEN 'reduced'
                    WHEN (o.value ->> 'sensitivity')::numeric < 2.25 THEN 'low'
                    WHEN (o.value ->> 'sensitivity')::numeric < 2.75 THEN 'very-low'
                    ELSE 'minimal'
                  END))
                ELSE o.value
              END), '{}'::jsonb)
            FROM jsonb_each(c."config" -> 'data' -> 'fieldOverrides') AS o
          ))
        ELSE c."config" -> 'data'
      END,
      'originalVersion', COALESCE(c."config" -> 'originalVersion', c."config" -> 'version')
    )
WHERE jsonb_typeof(c."config" -> 'version') = 'number'
  AND (c."config" ->> 'version')::numeric = 1
  AND jsonb_typeof(c."config" -> 'data') = 'object';
--> statement-breakpoint
-- Per-system exceptions: the same per field, plus the (unused) top-level
-- `sensitivity` the partial settings still accept.
UPDATE "anomaly_assignments" AS a
SET "config" = jsonb_build_object(
      'version', 2,
      'data', (
        SELECT CASE
          WHEN jsonb_typeof(d.data -> 'sensitivity') = 'number' THEN
            jsonb_set(d.data, '{sensitivity}', to_jsonb(CASE
              WHEN (d.data ->> 'sensitivity')::numeric < 0.6 THEN 'very-high'
              WHEN (d.data ->> 'sensitivity')::numeric < 0.85 THEN 'high'
              WHEN (d.data ->> 'sensitivity')::numeric < 1.25 THEN 'normal'
              WHEN (d.data ->> 'sensitivity')::numeric < 1.75 THEN 'reduced'
              WHEN (d.data ->> 'sensitivity')::numeric < 2.25 THEN 'low'
              WHEN (d.data ->> 'sensitivity')::numeric < 2.75 THEN 'very-low'
              ELSE 'minimal'
            END))
          ELSE d.data
        END
        FROM (
          SELECT CASE
            WHEN jsonb_typeof(a."config" -> 'data' -> 'fieldOverrides') = 'object' THEN
              jsonb_set(a."config" -> 'data', '{fieldOverrides}', (
                SELECT COALESCE(jsonb_object_agg(o.key,
                  CASE
                    WHEN jsonb_typeof(o.value -> 'sensitivity') = 'number' THEN
                      jsonb_set(o.value, '{sensitivity}', to_jsonb(CASE
                        WHEN (o.value ->> 'sensitivity')::numeric < 0.6 THEN 'very-high'
                        WHEN (o.value ->> 'sensitivity')::numeric < 0.85 THEN 'high'
                        WHEN (o.value ->> 'sensitivity')::numeric < 1.25 THEN 'normal'
                        WHEN (o.value ->> 'sensitivity')::numeric < 1.75 THEN 'reduced'
                        WHEN (o.value ->> 'sensitivity')::numeric < 2.25 THEN 'low'
                        WHEN (o.value ->> 'sensitivity')::numeric < 2.75 THEN 'very-low'
                        ELSE 'minimal'
                      END))
                    ELSE o.value
                  END), '{}'::jsonb)
                FROM jsonb_each(a."config" -> 'data' -> 'fieldOverrides') AS o
              ))
            ELSE a."config" -> 'data'
          END AS data
        ) AS d
      ),
      'originalVersion', COALESCE(a."config" -> 'originalVersion', a."config" -> 'version')
    )
WHERE jsonb_typeof(a."config" -> 'version') = 'number'
  AND (a."config" ->> 'version')::numeric = 1
  AND jsonb_typeof(a."config" -> 'data') = 'object';
