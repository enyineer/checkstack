CREATE TABLE "triage_wall_link_probes" (
	"client_hash" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "triage_wall_link_probes_window_idx" ON "triage_wall_link_probes" USING btree ("window_start");