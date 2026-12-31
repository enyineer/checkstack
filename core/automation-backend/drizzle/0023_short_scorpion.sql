ALTER TABLE "automation_runs" ADD COLUMN "dispatch_key" text;--> statement-breakpoint
ALTER TABLE "automation_window_events" ADD COLUMN "dispatch_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "automation_runs_dispatch_key_unique" ON "automation_runs" USING btree ("automation_id","dispatch_key");--> statement-breakpoint
CREATE UNIQUE INDEX "automation_window_events_dispatch_key_unique" ON "automation_window_events" USING btree ("automation_id","dispatch_key");