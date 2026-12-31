CREATE TABLE "auth_account_link_flows" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"challenge_id" text,
	"channel_id" text,
	"created_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_account_link_flows" ADD CONSTRAINT "auth_account_link_flows_request_id_auth_account_link_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."auth_account_link_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_account_link_flows_request_idx" ON "auth_account_link_flows" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "auth_account_link_flows_expires_at_idx" ON "auth_account_link_flows" USING btree ("expires_at");