CREATE TABLE "webhook_endpoint_health" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_status" integer,
	"last_error" text,
	"last_automation_id" text,
	"last_run_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
