CREATE INDEX "problem_events_at_idx" ON "problem_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "problems_opened_at_idx" ON "problems" USING btree ("opened_at");