CREATE TABLE "notification_identity_sign_ins" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"mode" text NOT NULL,
	"code_verifier" text NOT NULL,
	"nonce" text NOT NULL,
	"return_url" text NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_personal_identities" (
	"user_id" text NOT NULL,
	"strategy_qualified_id" text NOT NULL,
	"status" text NOT NULL,
	"address" jsonb NOT NULL,
	"address_key" text NOT NULL,
	"source" text NOT NULL,
	"matched_by" text,
	"display_name" text,
	"reason" text,
	"vouched" boolean DEFAULT false NOT NULL,
	"snoozed_until" timestamp,
	"prompted_at" timestamp,
	"verified_at" timestamp,
	"checked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_personal_identities_user_id_strategy_qualified_id_pk" PRIMARY KEY("user_id","strategy_qualified_id")
);
--> statement-breakpoint
CREATE INDEX "notification_identity_sign_ins_expires_idx" ON "notification_identity_sign_ins" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notification_personal_identities_key_idx" ON "notification_personal_identities" USING btree ("strategy_qualified_id","address_key");--> statement-breakpoint
CREATE INDEX "notification_personal_identities_status_idx" ON "notification_personal_identities" USING btree ("strategy_qualified_id","status");