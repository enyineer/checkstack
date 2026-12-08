CREATE TABLE "triage_home_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"view" text,
	"scope" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
