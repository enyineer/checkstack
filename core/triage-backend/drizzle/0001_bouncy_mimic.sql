CREATE TABLE "triage_wall_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"token_hash" text NOT NULL,
	"view" text DEFAULT 'home' NOT NULL,
	"scope" jsonb NOT NULL,
	"environment_id" text,
	"created_by_user_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"rate_window_start" timestamp with time zone,
	"rate_window_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "triage_wall_links_creator_idx" ON "triage_wall_links" USING btree ("created_by_user_id");