CREATE TABLE "problem_events" (
	"problem_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"type" text NOT NULL,
	"severity" text,
	"note" text,
	CONSTRAINT "problem_events_problem_id_seq_pk" PRIMARY KEY("problem_id","seq")
);
--> statement-breakpoint
CREATE TABLE "problem_links" (
	"problem_id" uuid NOT NULL,
	"link_type_id" text NOT NULL,
	"object_id" text NOT NULL,
	"label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "problem_links_problem_id_link_type_id_object_id_pk" PRIMARY KEY("problem_id","link_type_id","object_id")
);
--> statement-breakpoint
CREATE TABLE "problem_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"problem_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"event_type" text NOT NULL,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_until" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"dispatched_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "problem_source_events" (
	"kind_id" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"source_event_id" text NOT NULL,
	"problem_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "problem_source_events_kind_id_dedupe_key_source_event_id_pk" PRIMARY KEY("kind_id","dedupe_key","source_event_id")
);
--> statement-breakpoint
CREATE TABLE "problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind_id" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"key" jsonb NOT NULL,
	"gate_id" text NOT NULL,
	"system_id" text,
	"environment_id" text,
	"state" text NOT NULL,
	"severity" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"opened_at" timestamp with time zone NOT NULL,
	"last_bad_at" timestamp with time zone NOT NULL,
	"recovering_since" timestamp with time zone,
	"close_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"flap_count" integer DEFAULT 0 NOT NULL,
	"flap_started_at" timestamp with time zone,
	"occurrence" integer DEFAULT 1 NOT NULL,
	"recovery_ms" integer NOT NULL,
	"flap_lookback_ms" integer,
	"evidence_at_open" jsonb NOT NULL,
	"evidence_at_close" jsonb,
	"evidence_latest" jsonb NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"muted_by_kind" text,
	"muted_by_id" text,
	"open_notified" boolean DEFAULT false NOT NULL,
	"seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "problem_events" ADD CONSTRAINT "problem_events_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "problem_links" ADD CONSTRAINT "problem_links_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "problem_outbox" ADD CONSTRAINT "problem_outbox_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "problem_links_object_idx" ON "problem_links" USING btree ("link_type_id","object_id");--> statement-breakpoint
CREATE UNIQUE INDEX "problem_outbox_problem_seq_uq" ON "problem_outbox" USING btree ("problem_id","seq");--> statement-breakpoint
CREATE INDEX "problem_outbox_pending_idx" ON "problem_outbox" USING btree ("id") WHERE dispatched_at IS NULL;--> statement-breakpoint
CREATE INDEX "problem_source_events_received_idx" ON "problem_source_events" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "problems_active_key_uq" ON "problems" USING btree ("kind_id","dedupe_key") WHERE closed_at IS NULL;--> statement-breakpoint
CREATE INDEX "problems_key_closed_idx" ON "problems" USING btree ("kind_id","dedupe_key","closed_at");--> statement-breakpoint
CREATE INDEX "problems_kind_gate_opened_idx" ON "problems" USING btree ("kind_id","gate_id","opened_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "problems_system_idx" ON "problems" USING btree ("system_id");--> statement-breakpoint
CREATE INDEX "problems_close_at_idx" ON "problems" USING btree ("close_at") WHERE closed_at IS NULL;--> statement-breakpoint
CREATE INDEX "problems_closed_at_idx" ON "problems" USING btree ("closed_at");--> statement-breakpoint
CREATE INDEX "problems_muted_idx" ON "problems" USING btree ("muted_by_kind","muted_by_id") WHERE muted_by_kind IS NOT NULL;