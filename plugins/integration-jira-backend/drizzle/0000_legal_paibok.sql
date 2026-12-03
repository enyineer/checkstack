CREATE TABLE "jira_issue_snapshots" (
	"connection_id" text NOT NULL,
	"issue_id" text NOT NULL,
	"issue_key" text NOT NULL,
	"project_key" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"jira_updated_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jira_issue_snapshots_connection_id_issue_id_pk" PRIMARY KEY("connection_id","issue_id")
);
--> statement-breakpoint
CREATE TABLE "jira_poll_cursors" (
	"connection_id" text NOT NULL,
	"project_key" text NOT NULL,
	"cursor" timestamp with time zone NOT NULL,
	"baselined_at" timestamp with time zone NOT NULL,
	"last_polled_at" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "jira_poll_cursors_connection_id_project_key_pk" PRIMARY KEY("connection_id","project_key")
);
--> statement-breakpoint
CREATE INDEX "jira_issue_snapshots_project_idx" ON "jira_issue_snapshots" USING btree ("connection_id","project_key");