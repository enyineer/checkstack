CREATE TABLE "status_page_sent_mails" (
	"delivery_key" text NOT NULL,
	"subscriber_id" text NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "status_page_sent_mails_delivery_key_subscriber_id_pk" PRIMARY KEY("delivery_key","subscriber_id")
);
--> statement-breakpoint
ALTER TABLE "status_page_subscribers" ADD COLUMN "scope_change_token" text;--> statement-breakpoint
ALTER TABLE "status_page_subscribers" ADD COLUMN "scope_change_categories" text[];--> statement-breakpoint
ALTER TABLE "status_page_subscribers" ADD COLUMN "scope_change_system_ids" text[];--> statement-breakpoint
ALTER TABLE "status_page_subscribers" ADD COLUMN "scope_change_requested_at" timestamp;--> statement-breakpoint
ALTER TABLE "status_page_sent_mails" ADD CONSTRAINT "status_page_sent_mails_subscriber_id_status_page_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."status_page_subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "status_page_sent_mails_subscriber_idx" ON "status_page_sent_mails" USING btree ("subscriber_id");--> statement-breakpoint
CREATE INDEX "status_page_sent_mails_sent_at_idx" ON "status_page_sent_mails" USING btree ("sent_at");