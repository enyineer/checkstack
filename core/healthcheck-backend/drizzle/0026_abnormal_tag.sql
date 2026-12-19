CREATE TABLE "health_check_run_captures" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"configuration_id" uuid NOT NULL,
	"system_id" text NOT NULL,
	"environment_id" text,
	"source_id" text,
	"healthy" boolean NOT NULL,
	"captures" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "health_check_run_captures" ADD CONSTRAINT "health_check_run_captures_run_id_health_check_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."health_check_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "health_check_run_captures_slice_idx" ON "health_check_run_captures" USING btree ("configuration_id","system_id","environment_id","source_id","healthy");--> statement-breakpoint
-- Assertion model v2: every stored flat rule list becomes the v2 shape (the
-- top-level list is the implicit "All of" group). Each legacy rule gets a
-- stable id, optional=false, severity=unhealthy, an explicit expectedType
-- (number/boolean from the stored value's JSON type; "any" for text values
-- and for every JSONPath rule, which compared leniently before) and, for a
-- JSONPath that can match several values, match="every". The editor's legacy
-- "<field>.$" suffix is dropped (the JSONPath lives in jsonPath). Items that
-- already carry an id or are groups are left untouched, so the statement is
-- idempotent.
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
                WHEN jsonb_typeof(a.item) <> 'object'
                  OR a.item ? 'kind'
                  OR a.item ? 'id' THEN a.item
                ELSE
                  a.item
                  || jsonb_build_object(
                    'field', regexp_replace(COALESCE(a.item ->> 'field', ''), '\.\$$', ''),
                    'id', 'm' || substr(md5(c."id"::text || ':' || COALESCE(e.entry ->> 'id', e.idx::text) || ':' || a.ord::text), 1, 8),
                    'optional', false,
                    'severity', 'unhealthy',
                    'expectedType',
                      CASE
                        WHEN COALESCE(a.item ->> 'jsonPath', '') <> '' THEN 'any'
                        WHEN jsonb_typeof(a.item -> 'value') = 'number' THEN 'number'
                        WHEN jsonb_typeof(a.item -> 'value') = 'boolean' THEN 'boolean'
                        ELSE 'any'
                      END
                  )
                  || CASE
                    WHEN COALESCE(a.item ->> 'jsonPath', '') ~ '(\*|\.\.|\[\s*\?|\[[^]]*[:,][^]]*\])'
                      THEN '{"match": "every"}'::jsonb
                    ELSE '{}'::jsonb
                  END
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
