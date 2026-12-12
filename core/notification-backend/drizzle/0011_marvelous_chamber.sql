CREATE TABLE "notification_alert_types" (
	"alert_type_id" text PRIMARY KEY NOT NULL,
	"owner_plugin" text NOT NULL,
	"local_id" text NOT NULL,
	"display_title" text NOT NULL,
	"display_description" text NOT NULL,
	"display_icon_name" text,
	"about_target_type_ids" text[] NOT NULL,
	"registered_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_follow_migrations" (
	"legacy_spec_id" text PRIMARY KEY NOT NULL,
	"alert_type_id" text NOT NULL,
	"migrated_follows" integer NOT NULL,
	"migrated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_follows" (
	"user_id" text NOT NULL,
	"target_type_id" text NOT NULL,
	"resource_key" text NOT NULL,
	"mode" text NOT NULL,
	"alert_type_ids" text[],
	"min_importance" text DEFAULT 'info' NOT NULL,
	"label" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_follows_user_id_target_type_id_resource_key_pk" PRIMARY KEY("user_id","target_type_id","resource_key")
);
--> statement-breakpoint
CREATE INDEX "notification_follows_resource_idx" ON "notification_follows" USING btree ("target_type_id","resource_key");