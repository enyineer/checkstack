CREATE TABLE "page_events" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"level" integer,
	"cycle" integer,
	"user_id" text,
	"channel" text,
	"detail" text
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" text PRIMARY KEY NOT NULL,
	"system_id" text NOT NULL,
	"problem_id" text,
	"incident_id" text,
	"dedupe_key" text NOT NULL,
	"title" text NOT NULL,
	"severity" text,
	"status" text DEFAULT 'open' NOT NULL,
	"source" text NOT NULL,
	"policy_id" text,
	"schedule_id" text,
	"current_level" integer DEFAULT 0 NOT NULL,
	"cycle" integer DEFAULT 0 NOT NULL,
	"next_escalation_at" timestamp,
	"opened_by_user_id" text,
	"opened_at" timestamp DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp,
	"acknowledged_by_user_id" text,
	"acknowledged_via" text,
	"resolved_at" timestamp,
	"expired_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule_on_call_state" (
	"schedule_id" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_events" ADD CONSTRAINT "page_events_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_events_page_idx" ON "page_events" USING btree ("page_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_active_key_uq" ON "pages" USING btree ("dedupe_key") WHERE status IN ('open', 'acknowledged');--> statement-breakpoint
CREATE INDEX "pages_status_opened_idx" ON "pages" USING btree ("status","opened_at");--> statement-breakpoint
CREATE INDEX "pages_system_idx" ON "pages" USING btree ("system_id","opened_at");--> statement-breakpoint
CREATE INDEX "pages_problem_idx" ON "pages" USING btree ("problem_id");--> statement-breakpoint
CREATE INDEX "pages_due_idx" ON "pages" USING btree ("next_escalation_at") WHERE status = 'open';