CREATE TABLE "tour_baseline" (
	"user_id" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_chapter_progress" (
	"user_id" text NOT NULL,
	"chapter_id" text NOT NULL,
	"state" text DEFAULT 'offered' NOT NULL,
	"seen_version" integer DEFAULT 0 NOT NULL,
	"usable_level" text,
	"snoozed_until" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tour_chapter_progress_user_id_chapter_id_pk" PRIMARY KEY("user_id","chapter_id")
);
