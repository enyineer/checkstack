CREATE TABLE "notification_channel_delivery_prefs" (
	"user_id" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"mode" text DEFAULT 'instant' NOT NULL,
	"daily_at" text DEFAULT '09:00' NOT NULL,
	"respect_quiet_hours" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_channel_delivery_prefs_user_id_strategy_qualified_id_pk" PRIMARY KEY("user_id","strategy_qualified_id")
);
--> statement-breakpoint
CREATE TABLE "notification_channel_identities" (
	"strategy_qualified_id" text NOT NULL,
	"external_user_id" text NOT NULL,
	"user_id" text NOT NULL,
	"display_name" text,
	"linked_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_channel_identities_strategy_qualified_id_external_user_id_pk" PRIMARY KEY("strategy_qualified_id","external_user_id")
);
--> statement-breakpoint
CREATE TABLE "notification_channel_link_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"external_user_id" text NOT NULL,
	"display_name" text,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_digest_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"notification_id" uuid,
	"payload" jsonb NOT NULL,
	"importance" text DEFAULT 'info' NOT NULL,
	"held_by" text NOT NULL,
	"release_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"claimed_at" timestamp,
	"claim_token" text,
	"delivered_at" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_interaction_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"action_id" text NOT NULL,
	"params" jsonb NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"recipient_user_id" text NOT NULL,
	"notification_id" uuid,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_interaction_replays" (
	"replay_key" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_thread_messages" (
	"thread_key" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"user_id" text NOT NULL,
	"external_id" text NOT NULL,
	"external_meta" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_thread_messages_thread_key_strategy_qualified_id_user_id_pk" PRIMARY KEY("thread_key","strategy_qualified_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "notification_user_delivery_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"quiet_hours_enabled" boolean DEFAULT false NOT NULL,
	"quiet_start" text DEFAULT '22:00' NOT NULL,
	"quiet_end" text DEFAULT '07:00' NOT NULL,
	"critical_bypass" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notification_channel_identities_user_idx" ON "notification_channel_identities" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_channel_link_requests_expires_idx" ON "notification_channel_link_requests" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notification_digest_items_due_idx" ON "notification_digest_items" USING btree ("delivered_at","release_at");--> statement-breakpoint
CREATE INDEX "notification_digest_items_user_strategy_idx" ON "notification_digest_items" USING btree ("user_id","strategy_qualified_id");--> statement-breakpoint
CREATE INDEX "notification_interaction_actions_expires_idx" ON "notification_interaction_actions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notification_interaction_replays_expires_idx" ON "notification_interaction_replays" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notification_thread_messages_updated_idx" ON "notification_thread_messages" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "notification_delivery_attempts_strategy_attempted_idx" ON "notification_delivery_attempts" USING btree ("strategy_qualified_id","attempted_at");--> statement-breakpoint
CREATE INDEX "notification_delivery_attempts_status_attempted_idx" ON "notification_delivery_attempts" USING btree ("status","attempted_at");