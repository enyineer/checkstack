CREATE TABLE "triage_acknowledgements" (
	"system_id" text PRIMARY KEY NOT NULL,
	"acked_by_user_id" text NOT NULL,
	"acked_by_name" text NOT NULL,
	"acked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fingerprint" text NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "triage_snoozes" (
	"user_id" text NOT NULL,
	"system_id" text NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "triage_snoozes_user_id_system_id_pk" PRIMARY KEY("user_id","system_id")
);
--> statement-breakpoint
CREATE INDEX "triage_snoozes_until_idx" ON "triage_snoozes" USING btree ("until");