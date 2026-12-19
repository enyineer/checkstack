CREATE TABLE "external_user_mappings" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"connection_ref" text DEFAULT '' NOT NULL,
	"external_id" text NOT NULL,
	"external_name" text,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "external_user_mappings_external_unique" ON "external_user_mappings" USING btree ("provider_id","connection_ref","external_id");--> statement-breakpoint
CREATE INDEX "external_user_mappings_user_idx" ON "external_user_mappings" USING btree ("user_id");