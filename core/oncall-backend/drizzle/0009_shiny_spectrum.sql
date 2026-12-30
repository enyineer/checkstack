ALTER TABLE "escalation_policies" ADD COLUMN "min_severity" text DEFAULT 'info' NOT NULL;--> statement-breakpoint
ALTER TABLE "escalation_policies" ADD COLUMN "problem_kind_ids" jsonb;