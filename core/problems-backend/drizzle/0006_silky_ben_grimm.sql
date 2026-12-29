ALTER TABLE "problem_events" ADD COLUMN "ref" jsonb;--> statement-breakpoint
ALTER TABLE "problem_outbox" ADD COLUMN "trigger_emitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "announced_severity" text;