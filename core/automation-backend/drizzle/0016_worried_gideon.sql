CREATE INDEX "automation_artifacts_run_idx" ON "automation_artifacts" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "automation_artifacts_step_idx" ON "automation_artifacts" USING btree ("step_id");--> statement-breakpoint
CREATE INDEX "automation_artifacts_context_action_idx" ON "automation_artifacts" USING btree ("automation_id","context_key","action_id","created_at");--> statement-breakpoint
CREATE INDEX "automation_runs_finished_idx" ON "automation_runs" USING btree ("finished_at");