CREATE TABLE "secret_policy" (
	"name" text PRIMARY KEY NOT NULL,
	"rotate_every_days" integer,
	"rotated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
