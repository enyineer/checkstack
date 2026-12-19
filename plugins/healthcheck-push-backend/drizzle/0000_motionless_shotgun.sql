CREATE TABLE "push_endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"configuration_id" text NOT NULL,
	"system_id" text NOT NULL,
	"environment_id" text,
	"token_hash" text NOT NULL,
	"token_created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_ping_at" timestamp with time zone,
	"last_ping_status" text,
	"last_ping" jsonb,
	"last_start_at" timestamp with time zone,
	"next_deadline" timestamp with time zone,
	"missed_for" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "push_endpoints_token_hash_uq" ON "push_endpoints" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "push_endpoints_slice_uq" ON "push_endpoints" USING btree ("configuration_id","system_id",coalesce("environment_id", ''));--> statement-breakpoint
CREATE INDEX "push_endpoints_deadline_idx" ON "push_endpoints" USING btree ("next_deadline") WHERE "push_endpoints"."next_deadline" IS NOT NULL;