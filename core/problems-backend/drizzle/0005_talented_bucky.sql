ALTER TABLE "problems" ADD COLUMN "story_at_open" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "story_latest" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "story_at_close" jsonb;