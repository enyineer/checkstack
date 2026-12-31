DROP INDEX "slo_daily_snapshots_objective_date_idx";--> statement-breakpoint
-- A job run that was delivered again stored a second snapshot of its day.
DELETE FROM "slo_daily_snapshots" AS a USING "slo_daily_snapshots" AS b
WHERE a."objective_id" = b."objective_id" AND a."date" = b."date" AND a."id" > b."id";
--> statement-breakpoint
CREATE UNIQUE INDEX "slo_daily_snapshots_objective_date_unique" ON "slo_daily_snapshots" USING btree ("objective_id","date");