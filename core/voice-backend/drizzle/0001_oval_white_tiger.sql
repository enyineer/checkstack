CREATE TABLE "call_flows" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"team_id" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"steps" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "call_records" (
	"call_id" text PRIMARY KEY NOT NULL,
	"notification_id" text,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"to_address" text NOT NULL,
	"flow_id" text,
	"locale" text DEFAULT 'en' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"outcome" text,
	"digits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"timeline" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"compiled_flow" jsonb NOT NULL,
	"interpreter_state" jsonb NOT NULL,
	"variables" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ack_action_id" text,
	"strategy_qualified_id" text,
	"ack_resolved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ALTER COLUMN "id" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "items" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
CREATE INDEX "call_flows_team_idx" ON "call_flows" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "call_flows_default_per_scope_idx" ON "call_flows" USING btree (coalesce("team_id", '')) WHERE "call_flows"."is_default";--> statement-breakpoint
CREATE INDEX "call_records_user_created_idx" ON "call_records" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "call_records_notification_idx" ON "call_records" USING btree ("notification_id");--> statement-breakpoint
-- Seed the global default call flow (data): present on a fresh install and on
-- an upgrade, in the same migration that creates the table. Mirrors
-- `defaultCallFlowSteps()` in voice-common. A fixed id keeps it idempotent.
INSERT INTO "call_flows" ("id", "name", "team_id", "is_default", "steps")
VALUES ('default-alert-call', 'Default alert call', NULL, true, '[{"id":"alert","type":"gather","prompt":{"en":"Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to repeat."},"timeoutSeconds":8,"maxDigits":1,"keys":{"1":{"action":"acknowledge","confirm":{"en":"Acknowledged. Thank you."}},"2":{"action":"decline","confirm":{"en":"Declined."}},"9":{"action":"repeat"}},"onTimeout":{"action":"repeat"},"maxRepeats":2}]'::jsonb)
ON CONFLICT ("id") DO NOTHING;
