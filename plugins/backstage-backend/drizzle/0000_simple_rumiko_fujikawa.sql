CREATE TABLE "backstage_entity_links" (
	"entity_ref" text NOT NULL,
	"system_id" text NOT NULL,
	"location" text NOT NULL,
	"provenance" text DEFAULT 'annotation' NOT NULL,
	"ignored" boolean DEFAULT false NOT NULL,
	"ignored_by" text,
	"ignored_at" timestamp with time zone,
	"reason" text,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "backstage_entity_links_entity_ref_system_id_pk" PRIMARY KEY("entity_ref","system_id")
);
