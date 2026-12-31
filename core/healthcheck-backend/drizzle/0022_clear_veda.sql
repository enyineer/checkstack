CREATE TABLE "health_check_config_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"configuration_id" uuid NOT NULL,
	"configuration_name" text NOT NULL,
	"system_id" text,
	"action" text NOT NULL,
	"source" text NOT NULL,
	"actor" text,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "health_check_config_changes_config_created_idx" ON "health_check_config_changes" USING btree ("configuration_id","created_at");--> statement-breakpoint
CREATE INDEX "health_check_config_changes_system_created_idx" ON "health_check_config_changes" USING btree ("system_id","created_at");--> statement-breakpoint
CREATE INDEX "health_check_config_changes_created_idx" ON "health_check_config_changes" USING btree ("created_at");