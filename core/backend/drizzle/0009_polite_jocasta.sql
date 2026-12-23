CREATE TABLE "platform_instances" (
	"id" text PRIMARY KEY NOT NULL,
	"hostname" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plugin_instance_states" (
	"instance_id" text NOT NULL,
	"plugin_name" text NOT NULL,
	"status" text NOT NULL,
	"version" text NOT NULL,
	"digest" text,
	"running_version" text,
	"code" text,
	"error" text,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plugin_instance_states_instance_id_plugin_name_pk" PRIMARY KEY("instance_id","plugin_name")
);
--> statement-breakpoint
ALTER TABLE "plugins" ADD COLUMN "data_schema" text;--> statement-breakpoint
ALTER TABLE "plugin_instance_states" ADD CONSTRAINT "plugin_instance_states_instance_id_platform_instances_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."platform_instances"("id") ON DELETE cascade ON UPDATE no action;