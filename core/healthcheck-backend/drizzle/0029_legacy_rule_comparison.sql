-- Rules written before 1.0 keep comparing the way they did.
--
-- 0026 moved every stored rule to the 1.0 model, which treats missing and null
-- fields, lists and numeric text differently: `$.error` "is not" "fatal" passed
-- on a response without `error` and would now fail, and so would "includes" on
-- `$.items[*].status`. An upgrade must not turn a healthy check red, so every
-- rule 0026 converted, and that nobody has changed since, is marked to keep the
-- old comparison (`evaluateLegacyOperator`). `isTrue` / `isFalse` on a plain
-- field are identical in both and stay unmarked (`needsLegacyComparison`).
--
-- 0026 gave converted rules an id of "m" plus 8 hex digits; a rule created in
-- the 1.0 editor never has one. A rule whose optional, severity, type or match
-- differs from what 0026 wrote was edited in a release candidate and is left
-- alone. Idempotent: a marked rule is skipped.
UPDATE "health_check_configurations" AS c
SET "collectors" = (
  SELECT jsonb_agg(
    CASE
      WHEN jsonb_typeof(e.entry -> 'assertions') = 'array' THEN
        jsonb_set(
          e.entry,
          '{assertions}',
          COALESCE((
            SELECT jsonb_agg(
              CASE
                WHEN jsonb_typeof(a.item) = 'object'
                  AND a.item ->> 'id' ~ '^m[0-9a-f]{8}$'
                  AND NOT a.item ? 'kind'
                  AND NOT a.item ? 'legacyComparison'
                  AND a.item -> 'optional' = 'false'::jsonb
                  AND a.item ->> 'severity' = 'unhealthy'
                  AND a.item ->> 'operator' IN (
                    'equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan',
                    'greaterThanOrEqual', 'contains', 'startsWith', 'endsWith', 'matches',
                    'isEmpty', 'isNotEmpty', 'isTrue', 'isFalse', 'includes', 'notIncludes',
                    'lengthEquals', 'lengthGreaterThan', 'lengthLessThan', 'exists', 'notExists'
                  )
                  AND (
                    btrim(COALESCE(a.item ->> 'jsonPath', '')) <> ''
                    OR a.item ->> 'operator' NOT IN ('isTrue', 'isFalse')
                  )
                  AND a.item ->> 'expectedType' = CASE
                    WHEN COALESCE(a.item ->> 'jsonPath', '') <> '' THEN 'any'
                    WHEN jsonb_typeof(a.item -> 'value') = 'number' THEN 'number'
                    WHEN jsonb_typeof(a.item -> 'value') = 'boolean' THEN 'boolean'
                    ELSE 'any'
                  END
                  AND COALESCE(a.item ->> 'match', '') = CASE
                    WHEN COALESCE(a.item ->> 'jsonPath', '') ~ '(\*|\.\.|\[\s*\?|\[[^]]*[:,][^]]*\])' THEN 'every'
                    ELSE ''
                  END
                THEN a.item || '{"legacyComparison": true}'::jsonb
                ELSE a.item
              END
              ORDER BY a.ord
            )
            FROM jsonb_array_elements(e.entry -> 'assertions') WITH ORDINALITY AS a(item, ord)
          ), '[]'::jsonb)
        )
      ELSE e.entry
    END
    ORDER BY e.idx
  )
  FROM jsonb_array_elements(c."collectors") WITH ORDINALITY AS e(entry, idx)
)
WHERE jsonb_typeof(c."collectors") = 'array'
  AND jsonb_array_length(c."collectors") > 0;
