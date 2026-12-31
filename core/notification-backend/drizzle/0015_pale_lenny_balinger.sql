CREATE TABLE "notification_team_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"name" text NOT NULL,
	"address" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"verified_at" timestamp,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"last_delivered_at" timestamp,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "notification_team_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_channel_id" uuid NOT NULL,
	"idempotency_key" text,
	"alert_type_id" text NOT NULL,
	"title" text NOT NULL,
	"status" "notification_delivery_status" NOT NULL,
	"error_message" text,
	"attempted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_team_follows" (
	"team_id" text NOT NULL,
	"target_type_id" text NOT NULL,
	"resource_key" text NOT NULL,
	"mode" text NOT NULL,
	"alert_type_ids" text[],
	"min_importance" text DEFAULT 'info' NOT NULL,
	"environment_ids" text[],
	"include_unscoped" boolean DEFAULT true NOT NULL,
	"label" text,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_team_follows_team_id_target_type_id_resource_key_pk" PRIMARY KEY("team_id","target_type_id","resource_key")
);
--> statement-breakpoint
CREATE TABLE "notification_team_thread_messages" (
	"thread_key" text NOT NULL,
	"team_channel_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"external_meta" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_team_thread_messages_thread_key_team_channel_id_pk" PRIMARY KEY("thread_key","team_channel_id")
);
--> statement-breakpoint
ALTER TABLE "notification_alert_types" ADD COLUMN "read_rule_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_team_deliveries" ADD CONSTRAINT "notification_team_deliveries_team_channel_id_notification_team_channels_id_fk" FOREIGN KEY ("team_channel_id") REFERENCES "public"."notification_team_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_team_thread_messages" ADD CONSTRAINT "notification_team_thread_messages_team_channel_id_notification_team_channels_id_fk" FOREIGN KEY ("team_channel_id") REFERENCES "public"."notification_team_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_team_channels_team_idx" ON "notification_team_channels" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_team_deliveries_dedupe_idx" ON "notification_team_deliveries" USING btree ("team_channel_id","idempotency_key") WHERE "notification_team_deliveries"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notification_team_deliveries_channel_attempted_idx" ON "notification_team_deliveries" USING btree ("team_channel_id","attempted_at");--> statement-breakpoint
CREATE INDEX "notification_team_deliveries_attempted_idx" ON "notification_team_deliveries" USING btree ("attempted_at");--> statement-breakpoint
CREATE INDEX "notification_team_follows_resource_idx" ON "notification_team_follows" USING btree ("target_type_id","resource_key");--> statement-breakpoint
CREATE INDEX "notification_team_thread_messages_updated_idx" ON "notification_team_thread_messages" USING btree ("updated_at");