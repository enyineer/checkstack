DROP TABLE "notification_audience_dispatches";--> statement-breakpoint
CREATE TABLE "notification_audience_dispatches" (
	"resource_type" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_audience_dispatches_resource_type_idempotency_key_pk" PRIMARY KEY("resource_type","idempotency_key")
);
--> statement-breakpoint
CREATE INDEX "notification_audience_dispatches_created_idx" ON "notification_audience_dispatches" USING btree ("created_at");
