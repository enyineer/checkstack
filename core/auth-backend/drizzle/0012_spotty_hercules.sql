CREATE TABLE "consumed_one_time_id" (
	"key" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consumed_one_time_id_expires_at_idx" ON "consumed_one_time_id" USING btree ("expires_at");