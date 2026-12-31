ALTER TABLE "storage_move" ADD COLUMN "missing" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "storage_move" ADD COLUMN "missing_objects" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "storage_object" ADD COLUMN "last_used_at" timestamp with time zone;