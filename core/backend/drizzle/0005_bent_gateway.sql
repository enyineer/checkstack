CREATE TABLE "verification_rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"window_start" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "verification_rate_limits_window_start_idx" ON "verification_rate_limits" USING btree ("window_start");