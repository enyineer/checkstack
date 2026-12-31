ALTER TABLE "health_check_aggregates" ADD COLUMN "latency_count" integer;--> statement-breakpoint
-- Count the runs that recorded a latency in existing hourly summaries (the
-- weights of the stored latency distribution) and correct their average.
-- Summaries without a distribution keep NULL and are read as all runs.
UPDATE "health_check_aggregates" AS a
SET "latency_count" = d.samples,
    "avg_latency_ms" = round(a."latency_sum_ms"::numeric / d.samples)
FROM (
  SELECT "id", (
    SELECT sum(pair.entry::numeric)::int
    FROM jsonb_array_elements_text("tdigest_state") WITH ORDINALITY AS pair(entry, position)
    WHERE pair.position % 2 = 0
  ) AS samples
  FROM "health_check_aggregates"
  WHERE jsonb_typeof("tdigest_state") = 'array'
) AS d
WHERE a."id" = d."id" AND d.samples > 0 AND a."latency_sum_ms" IS NOT NULL;
