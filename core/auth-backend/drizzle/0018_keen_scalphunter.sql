CREATE TABLE "auth_account_link_intents" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text,
	"provider_id" text NOT NULL,
	"created_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_account_link_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"asserted_email" text NOT NULL,
	"asserted_name" text,
	"target_user_id" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL,
	"decided_at" timestamp,
	"decided_by" text
);
--> statement-breakpoint
CREATE TABLE "auth_identity_audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"target_user_id" text,
	"details" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "invited_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_account_link_intents" ADD CONSTRAINT "auth_account_link_intents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_account_link_requests" ADD CONSTRAINT "auth_account_link_requests_target_user_id_user_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_account_link_intents_expires_at_idx" ON "auth_account_link_intents" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_account_link_requests_identity_target_uidx" ON "auth_account_link_requests" USING btree ("provider_id","account_id","target_user_id");--> statement-breakpoint
CREATE INDEX "auth_account_link_requests_status_idx" ON "auth_account_link_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "auth_identity_audit_events_created_at_idx" ON "auth_identity_audit_events" USING btree ("created_at");