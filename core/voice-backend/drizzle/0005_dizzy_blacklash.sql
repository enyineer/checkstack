CREATE TABLE "tts_clip_pins" (
	"owner" text NOT NULL,
	"key" text NOT NULL,
	CONSTRAINT "tts_clip_pins_owner_key_pk" PRIMARY KEY("owner","key")
);
--> statement-breakpoint
CREATE TABLE "tts_clips" (
	"key" text PRIMARY KEY NOT NULL,
	"audio_sha256" text NOT NULL,
	"format" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"engine_id" text NOT NULL,
	"voice" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_used_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voice_pronunciations" (
	"id" text PRIMARY KEY NOT NULL,
	"word" text NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "tts_clip_pins_key_idx" ON "tts_clip_pins" USING btree ("key");--> statement-breakpoint
CREATE INDEX "tts_clips_sha_idx" ON "tts_clips" USING btree ("audio_sha256");--> statement-breakpoint
CREATE INDEX "tts_clips_used_idx" ON "tts_clips" USING btree ("last_used_at");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_pronunciations_word_idx" ON "voice_pronunciations" USING btree (lower("word"));