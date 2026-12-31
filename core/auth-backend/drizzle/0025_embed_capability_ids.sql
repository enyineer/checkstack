-- The embed plugin declared its capabilities but never registered them, so roles
-- were given the default ones derived from its resource. Roles keep what they
-- have under the declared ids.
INSERT INTO "role_capability" ("role_id", "capability_id", "effect")
SELECT r."role_id", m."new_id", r."effect"
FROM "role_capability" r
JOIN (VALUES
  ('embed.widgetView', 'embed.view'),
  ('embed.widgetManage', 'embed.manage')
) AS m("old_id", "new_id") ON r."capability_id" = m."old_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "role_capability" WHERE "capability_id" IN ('embed.widgetView', 'embed.widgetManage');
