CREATE TABLE "page_external_links" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"target_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"external_id" text NOT NULL,
	"external_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_sync_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"page_id" text NOT NULL,
	"target_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"lease_until" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"delivered_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "paging_sync_targets" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"provider_id" text NOT NULL,
	"connection_ref" text NOT NULL,
	"external_service_id" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "schedules" ALTER COLUMN "provider_id" SET DEFAULT 'oncall.native';--> statement-breakpoint
ALTER TABLE "page_external_links" ADD CONSTRAINT "page_external_links_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_external_links" ADD CONSTRAINT "page_external_links_target_id_paging_sync_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."paging_sync_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_sync_outbox" ADD CONSTRAINT "page_sync_outbox_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_sync_outbox" ADD CONSTRAINT "page_sync_outbox_target_id_paging_sync_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."paging_sync_targets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "page_external_links_page_target" ON "page_external_links" USING btree ("page_id","target_id");--> statement-breakpoint
CREATE INDEX "page_external_links_external_idx" ON "page_external_links" USING btree ("provider_id","external_id");--> statement-breakpoint
CREATE INDEX "page_sync_outbox_queue_idx" ON "page_sync_outbox" USING btree ("target_id","page_id","status","seq");--> statement-breakpoint
CREATE INDEX "page_sync_outbox_pending_idx" ON "page_sync_outbox" USING btree ("created_at") WHERE status = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "paging_sync_targets_name_unique" ON "paging_sync_targets" USING btree ("name");
--> statement-breakpoint
-- Provider ids are plugin-qualified now (<pluginId>.<id>): the built-in schedules and
-- the GoAlert provider, stored on schedules and on external user mappings.
UPDATE "schedules" SET "provider_id" = 'oncall.native' WHERE "provider_id" = 'native';
--> statement-breakpoint
UPDATE "schedules" SET "provider_id" = 'oncall-goalert.goalert' WHERE "provider_id" = 'goalert';
--> statement-breakpoint
UPDATE "external_user_mappings" SET "provider_id" = 'oncall-goalert.goalert' WHERE "provider_id" = 'goalert';
