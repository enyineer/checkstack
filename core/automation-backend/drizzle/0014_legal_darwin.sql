CREATE TABLE "automation_target_latches" (
	"automation_id" text NOT NULL,
	"trigger_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"latched_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "automation_target_latches_automation_id_trigger_id_pk" PRIMARY KEY("automation_id","trigger_id")
);
--> statement-breakpoint
ALTER TABLE "automation_target_latches" ADD CONSTRAINT "automation_target_latches_automation_id_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."automations"("id") ON DELETE cascade ON UPDATE no action;