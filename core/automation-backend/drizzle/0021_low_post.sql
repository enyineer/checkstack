ALTER TABLE "automation_dwell_timers" ADD COLUMN "payload_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "trigger_payload_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "entity_transitions" ADD COLUMN "state_version" integer DEFAULT 1 NOT NULL;