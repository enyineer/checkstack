ALTER TABLE "automation_runs" ADD COLUMN "queued_at" timestamp;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "queued_event" jsonb;--> statement-breakpoint
CREATE INDEX "automation_runs_queued_idx" ON "automation_runs" USING btree ("automation_id","context_key","queued_at") WHERE "automation_runs"."status" = 'pending';