ALTER TABLE "pages" ADD COLUMN "problem_episode" integer;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "handoff_target" jsonb;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "handoff_due_at" timestamp;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "handoff_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "external_closed_at" timestamp;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "system_deleted_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "pages_problem_episode_uq" ON "pages" USING btree ("dedupe_key","problem_episode") WHERE problem_episode IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pages_handoff_due_idx" ON "pages" USING btree ("handoff_due_at") WHERE handoff_due_at IS NOT NULL;--> statement-breakpoint
CREATE INDEX "pages_system_deleted_idx" ON "pages" USING btree ("system_deleted_at") WHERE system_deleted_at IS NOT NULL;