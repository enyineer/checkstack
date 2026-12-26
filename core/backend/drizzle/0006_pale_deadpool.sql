CREATE TABLE "hook_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"hook_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"meta" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"claimed_until" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL,
	"dispatched_at" timestamp,
	"last_error" text
);
--> statement-breakpoint
CREATE INDEX "hook_outbox_pending_idx" ON "hook_outbox" USING btree ("id") WHERE dispatched_at IS NULL;