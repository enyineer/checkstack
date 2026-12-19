CREATE TABLE "notification_chat_link_claims" (
	"strategy_qualified_id" text NOT NULL,
	"external_user_id" text NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notification_chat_link_claims_strategy_qualified_id_external_user_id_pk" PRIMARY KEY("strategy_qualified_id","external_user_id")
);
--> statement-breakpoint
CREATE INDEX "notification_chat_link_claims_expires_idx" ON "notification_chat_link_claims" USING btree ("expires_at");