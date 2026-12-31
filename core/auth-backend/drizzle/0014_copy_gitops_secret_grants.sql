-- M18: secrets moved from the GitOps page to the Secrets platform
-- (Settings > Organization > Secrets), gated by `secrets.secret.read` /
-- `secrets.secret.manage`. Copy every role grant of the old
-- `gitops.secret.*` rules to the new ones so nobody loses access. The old
-- grants are kept (the deprecated GitOps secret proxies still check them).
--
-- The access_rule rows are inserted first because role_access_rule has a FK to
-- access_rule and the boot-time access-rule sync runs AFTER migrations; the
-- sync later fills in the descriptions. Idempotent (ON CONFLICT DO NOTHING).
INSERT INTO "access_rule" ("id", "description")
SELECT v.id, v.description
FROM (VALUES
  ('secrets.secret.read', 'View secrets (names and metadata, never values)'),
  ('secrets.secret.manage', 'Create, update, rotate and delete secrets')
) AS v(id, description)
WHERE EXISTS (
  SELECT 1 FROM "role_access_rule"
  WHERE "access_rule_id" IN ('gitops.secret.read', 'gitops.secret.manage')
)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_access_rule" ("role_id", "access_rule_id")
SELECT "role_id", 'secrets.secret.read'
FROM "role_access_rule"
WHERE "access_rule_id" = 'gitops.secret.read'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_access_rule" ("role_id", "access_rule_id")
SELECT "role_id", 'secrets.secret.manage'
FROM "role_access_rule"
WHERE "access_rule_id" = 'gitops.secret.manage'
ON CONFLICT DO NOTHING;
