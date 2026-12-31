CREATE TABLE "plugin_data_conflicts" (
	"plugin_id" text NOT NULL,
	"previous_plugin_id" text NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"choice" text,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "plugin_data_conflicts_plugin_id_previous_plugin_id_pk" PRIMARY KEY("plugin_id","previous_plugin_id")
);
