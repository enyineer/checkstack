CREATE TABLE "provider_health" (
	"provider_id" text PRIMARY KEY NOT NULL,
	"stage" text,
	"message" text,
	"failing_since" timestamp with time zone,
	"unknown_destinations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unknown_alerts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failed_alerts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sign_in_failures" integer DEFAULT 0 NOT NULL,
	"next_probe_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"reset_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
