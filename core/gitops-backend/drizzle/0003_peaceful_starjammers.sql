CREATE TABLE "provenance_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provenance_id" text,
	"kind" text NOT NULL,
	"entity_id" text NOT NULL,
	"entity_name" text NOT NULL,
	"provider_id" text NOT NULL,
	"repository" text NOT NULL,
	"file_path" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL,
	"hash" text NOT NULL,
	"previous_hash" text,
	"outcome" text NOT NULL,
	"error_message" text
);
--> statement-breakpoint
ALTER TABLE "provenance_events" ADD CONSTRAINT "provenance_events_provenance_id_provenance_id_fk" FOREIGN KEY ("provenance_id") REFERENCES "provenance"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "provenance_events_entity_at_idx" ON "provenance_events" USING btree ("kind","entity_id","at" DESC NULLS LAST);