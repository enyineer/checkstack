CREATE TABLE "automation_converted_subscriptions" (
	"subscription_id" text PRIMARY KEY NOT NULL,
	"converted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automation_run_state" ADD COLUMN "iteration_scopes" jsonb;--> statement-breakpoint
ALTER TABLE "automation_run_state" ADD COLUMN "owner" text;--> statement-breakpoint
ALTER TABLE "automation_target_latches" ADD COLUMN "dispatch_key" text;--> statement-breakpoint
ALTER TABLE "automation_wait_locks" ADD COLUMN "woken_at" timestamp;--> statement-breakpoint
ALTER TABLE "automation_wait_locks" ADD COLUMN "wake_payload" jsonb;--> statement-breakpoint
CREATE INDEX "automation_dwell_timers_context_idx" ON "automation_dwell_timers" USING btree ("context_key");--> statement-breakpoint
-- Subscriptions that were converted already: their automation may be deleted
-- from now on without coming back.
INSERT INTO "automation_converted_subscriptions" ("subscription_id")
SELECT DISTINCT substring("managed_by" from length('migrated-subscription:') + 1)
FROM "automations"
WHERE "managed_by" LIKE 'migrated-subscription:%'
ON CONFLICT DO NOTHING;
