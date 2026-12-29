CREATE TABLE "notification_fan_outs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"notification_id" uuid,
	"user_id" text,
	"payload" jsonb NOT NULL,
	"next_attempt_at" timestamp NOT NULL,
	"claim_token" text,
	"attempts" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_team_deliveries" ADD COLUMN "thread_key" text;--> statement-breakpoint
ALTER TABLE "notification_team_deliveries" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_fan_outs" ADD CONSTRAINT "notification_fan_outs_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_fan_outs_due_idx" ON "notification_fan_outs" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX "notification_fan_outs_notification_idx" ON "notification_fan_outs" USING btree ("notification_id");--> statement-breakpoint
CREATE INDEX "notification_team_deliveries_thread_idx" ON "notification_team_deliveries" USING btree ("team_channel_id","thread_key","created_at");