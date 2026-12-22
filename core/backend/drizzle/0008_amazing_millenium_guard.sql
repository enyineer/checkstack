CREATE TABLE "queue_skipped_jobs" (
	"queue" text NOT NULL,
	"consumer_group" text NOT NULL,
	"count" integer NOT NULL,
	"oldest_due_at" timestamp with time zone NOT NULL,
	"last_skipped_at" timestamp with time zone NOT NULL,
	CONSTRAINT "queue_skipped_jobs_queue_consumer_group_pk" PRIMARY KEY("queue","consumer_group")
);
--> statement-breakpoint
-- Events carry the time they happened from now on. Give it to those an earlier
-- release recorded and did not hand over yet, so old ones are recognized.
-- `created_at` was written by its default, in the time zone of the session.
UPDATE "hook_outbox"
SET "meta" = "meta" || jsonb_build_object(
  'occurredAt',
  to_char(("created_at" AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)
WHERE "dispatched_at" IS NULL AND NOT ("meta" ? 'occurredAt');
