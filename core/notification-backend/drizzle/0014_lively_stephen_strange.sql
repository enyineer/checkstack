ALTER TABLE "notification_follows" ADD COLUMN "environment_ids" text[];--> statement-breakpoint
ALTER TABLE "notification_follows" ADD COLUMN "include_unscoped" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;