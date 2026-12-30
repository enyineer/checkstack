CREATE TABLE "automation_pending_rule_grants" (
	"application_id" text NOT NULL,
	"access_rule_id" text NOT NULL,
	CONSTRAINT "automation_pending_rule_grants_application_id_access_rule_id_pk" PRIMARY KEY("application_id","access_rule_id")
);
--> statement-breakpoint
-- AI steps now ask their service account for the permission to use the
-- assistant. Accounts of automations that already have such a step keep working.
INSERT INTO "automation_pending_rule_grants" ("application_id", "access_rule_id")
SELECT DISTINCT "run_as_application_id", 'ai.chat.read'
FROM "automations"
WHERE "run_as_application_id" IS NOT NULL
  AND jsonb_path_exists("definition", '$.** ? (@.action == "automation.ai_analyze")')
ON CONFLICT DO NOTHING;
