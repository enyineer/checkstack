ALTER TABLE "automation_artifacts" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "automation_artifacts" ADD COLUMN "lifecycle_entity" text;--> statement-breakpoint
-- Backfill the artifact key the way new artifacts get it: the producing run's
-- system when that run was about exactly one, else the run's context key.
-- Idempotent: only rows without a key are touched. The lifecycle marker
-- (`lifecycle_entity`) is backfilled at boot per registered artifact type,
-- because only the owning plugin knows which data field holds the entity id.
UPDATE "automation_artifacts" AS a
SET "key" = CASE
  WHEN jsonb_typeof(r."subject" -> 'systems') = 'array'
    AND jsonb_array_length(r."subject" -> 'systems') = 1
    THEN r."subject" -> 'systems' ->> 0
  ELSE a."context_key"
END
FROM "automation_runs" AS r
WHERE r."id" = a."run_id"
  AND a."key" IS NULL;--> statement-breakpoint
CREATE INDEX "automation_artifacts_automation_type_key_idx" ON "automation_artifacts" USING btree ("automation_id","artifact_type","key","created_at");--> statement-breakpoint
CREATE INDEX "automation_artifacts_type_key_idx" ON "automation_artifacts" USING btree ("artifact_type","key","created_at");--> statement-breakpoint
CREATE INDEX "automation_artifacts_automation_created_idx" ON "automation_artifacts" USING btree ("automation_id","created_at");--> statement-breakpoint
CREATE INDEX "automation_artifacts_lifecycle_open_idx" ON "automation_artifacts" USING btree ("lifecycle_entity") WHERE "automation_artifacts"."closed_at" IS NULL;