CREATE TABLE "twilio_calls" (
	"call_id" text PRIMARY KEY NOT NULL,
	"call_sid" text,
	"turn" integer DEFAULT 0 NOT NULL,
	"last_response" text,
	"seen_statuses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "twilio_calls_created_idx" ON "twilio_calls" USING btree ("created_at");