ALTER TABLE "notification_interaction_actions" ADD COLUMN "params_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
-- Audience dispatch claims are now keyed by the QUALIFIED SINK ID (they were
-- keyed by the sink's resource type, so two sinks of one type shadowed each
-- other). The only in-tree sink is the status-page subscribers sink, so a
-- claim made before this migration carries over to it: a notification retried
-- across the upgrade is not delivered twice.
UPDATE "notification_audience_dispatches"
SET "resource_type" = 'statuspage.subscribers'
WHERE "resource_type" = 'catalog.system'
  AND NOT EXISTS (
    SELECT 1 FROM "notification_audience_dispatches" AS d
    WHERE d."resource_type" = 'statuspage.subscribers'
      AND d."idempotency_key" = "notification_audience_dispatches"."idempotency_key"
  );
