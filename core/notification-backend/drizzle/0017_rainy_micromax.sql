CREATE TABLE "notification_audience_dispatches" (
	"idempotency_key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "delivery_mode" text DEFAULT 'instant' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "daily_at" text DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "time_zone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "quiet_hours_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "quiet_start" text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "quiet_end" text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_channels" ADD COLUMN "critical_bypass" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "notification_audience_dispatches_created_idx" ON "notification_audience_dispatches" USING btree ("created_at");