CREATE TABLE "user_nav_item" (
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"target" jsonb NOT NULL,
	"label" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_nav_item_user_id_kind_key_pk" PRIMARY KEY("user_id","kind","key")
);
--> statement-breakpoint
CREATE TABLE "user_nav_preference" (
	"user_id" text PRIMARY KEY NOT NULL,
	"default_environment_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "user_nav_item_user_kind_visited_idx" ON "user_nav_item" USING btree ("user_id","kind","visited_at" DESC NULLS LAST);