ALTER TABLE "satellites" ADD COLUMN "last_connection_event_at" timestamp;--> statement-breakpoint
ALTER TABLE "satellites" ADD COLUMN "connection_id" text;--> statement-breakpoint
-- A satellite that is already disconnected or offline gets its edge time set
-- to the upgrade: one that stays away is then reported offline once its
-- offline threshold passes, like every later clean disconnect.
UPDATE "satellites" SET "last_connection_event_at" = now() WHERE "last_connection_event" IS NOT NULL;