ALTER TABLE "jira_poll_cursors" ADD COLUMN "sweep_after_issue_id" text;--> statement-breakpoint
ALTER TABLE "jira_poll_cursors" ADD COLUMN "last_sweep_completed_at" timestamp with time zone;