ALTER TABLE "log_patterns" ADD COLUMN "muted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "log_patterns" ADD COLUMN "muted_by" jsonb;--> statement-breakpoint
ALTER TABLE "log_patterns" ADD COLUMN "muted_reason" text;--> statement-breakpoint
ALTER TABLE "log_patterns" ADD COLUMN "muted_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "log_severity_buckets" ADD COLUMN "muted_count" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "log_severity_hourly" ADD COLUMN "muted_count" bigint DEFAULT 0 NOT NULL;