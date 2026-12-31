CREATE TABLE "verification_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_id" uuid,
	"purpose" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" text NOT NULL,
	"event" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "verification_challenges_active_idx" ON "verification_challenges" USING btree ("purpose","subject","user_id");--> statement-breakpoint
CREATE INDEX "verification_challenges_expires_idx" ON "verification_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "verification_events_user_created_idx" ON "verification_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_events_created_idx" ON "verification_events" USING btree ("created_at");