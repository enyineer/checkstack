CREATE TABLE "usage_counter_daily" (
	"day" date NOT NULL,
	"key" text NOT NULL,
	"count" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_counter_daily_day_key_pk" PRIMARY KEY("day","key")
);
--> statement-breakpoint
CREATE TABLE "usage_error_daily" (
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"error_class" text NOT NULL,
	"location_hash" text NOT NULL,
	"plugin_id" text NOT NULL,
	"count" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_error_daily_day_kind_error_class_location_hash_plugin_id_pk" PRIMARY KEY("day","kind","error_class","location_hash","plugin_id")
);
--> statement-breakpoint
CREATE TABLE "usage_reporting_state" (
	"id" text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	"level" text,
	"decided_at" timestamp with time zone,
	"acknowledged_schema_version" integer,
	"declined_at_major" integer,
	"installation_id" text NOT NULL,
	"last_report_at" timestamp with time zone,
	"last_report_payload" jsonb,
	"last_report_status" text
);
