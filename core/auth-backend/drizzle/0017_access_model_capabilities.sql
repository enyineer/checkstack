CREATE TABLE "access_model_migration" (
	"key" text PRIMARY KEY NOT NULL,
	"applied_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role_capability" (
	"role_id" text NOT NULL,
	"capability_id" text NOT NULL,
	"effect" text DEFAULT 'add' NOT NULL,
	CONSTRAINT "role_capability_role_id_capability_id_pk" PRIMARY KEY("role_id","capability_id")
);
--> statement-breakpoint
ALTER TABLE "role" ADD COLUMN "base_preset" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "role_capability" ADD CONSTRAINT "role_capability_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- 1.0 access model, step 1 of 2 (plain SQL): rename the access-rule ids that
-- the capability redesign merged or renamed, everywhere rule ids are stored in
-- the auth schema (role grants and the two "admin removed this default"
-- markers). A grant of an old id becomes a grant of its new id; rows that now
-- collide are merged (a role holding both `auth.roles.create.manage` and
-- `auth.roles.update.manage` ends up with ONE `auth.roles.manage`). A role that
-- held only ONE of a merged group of rules is widened to the merged rule; those
-- cases are listed in the 1.0 upgrade notes.
--
-- Step 2 (turning each role's rules into capabilities, replacing the old
-- "Users" role by the Viewer preset) needs the in-code capability registry, so
-- it runs once at boot in the auth plugin (`role-conversion.ts`), guarded by a
-- row in "access_model_migration" and an advisory lock.
--
-- The new rule rows are created here (without a description; the boot sync adds
-- it) because role_access_rule and the marker tables reference access_rule.
INSERT INTO "access_rule" ("id")
VALUES
  ('auth.users.manage'),
  ('auth.roles.manage'),
  ('ai.skill.manage'),
  ('triage.issues.operate'),
  ('dependency.dependency.read'),
  ('secrets.secret-reference.operate'),
  ('notification.notification.operate')
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_access_rule" ("role_id", "access_rule_id")
SELECT r."role_id", m."new_id"
FROM "role_access_rule" r
JOIN (VALUES
  ('auth.users.create.manage', 'auth.users.manage'),
  ('auth.roles.create.manage', 'auth.roles.manage'),
  ('auth.roles.update.manage', 'auth.roles.manage'),
  ('auth.roles.delete.manage', 'auth.roles.manage'),
  ('ai.skill-create.manage', 'ai.skill.manage'),
  ('triage.acknowledgement.manage', 'triage.issues.operate'),
  ('dependency.map.read', 'dependency.dependency.read'),
  ('secrets.secret.use.manage', 'secrets.secret-reference.operate'),
  ('notification.notification.send.manage', 'notification.notification.operate')
) AS m("old_id", "new_id") ON r."access_rule_id" = m."old_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "disabled_default_access_rule" ("access_rule_id", "disabled_at")
SELECT m."new_id", min(d."disabled_at")
FROM "disabled_default_access_rule" d
JOIN (VALUES
  ('auth.users.create.manage', 'auth.users.manage'),
  ('auth.roles.create.manage', 'auth.roles.manage'),
  ('auth.roles.update.manage', 'auth.roles.manage'),
  ('auth.roles.delete.manage', 'auth.roles.manage'),
  ('ai.skill-create.manage', 'ai.skill.manage'),
  ('triage.acknowledgement.manage', 'triage.issues.operate'),
  ('dependency.map.read', 'dependency.dependency.read'),
  ('secrets.secret.use.manage', 'secrets.secret-reference.operate'),
  ('notification.notification.send.manage', 'notification.notification.operate')
) AS m("old_id", "new_id") ON d."access_rule_id" = m."old_id"
GROUP BY m."new_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "disabled_public_default_access_rule" ("access_rule_id", "disabled_at")
SELECT m."new_id", min(d."disabled_at")
FROM "disabled_public_default_access_rule" d
JOIN (VALUES
  ('auth.users.create.manage', 'auth.users.manage'),
  ('auth.roles.create.manage', 'auth.roles.manage'),
  ('auth.roles.update.manage', 'auth.roles.manage'),
  ('auth.roles.delete.manage', 'auth.roles.manage'),
  ('ai.skill-create.manage', 'ai.skill.manage'),
  ('triage.acknowledgement.manage', 'triage.issues.operate'),
  ('dependency.map.read', 'dependency.dependency.read'),
  ('secrets.secret.use.manage', 'secrets.secret-reference.operate'),
  ('notification.notification.send.manage', 'notification.notification.operate')
) AS m("old_id", "new_id") ON d."access_rule_id" = m."old_id"
GROUP BY m."new_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "role_access_rule" WHERE "access_rule_id" IN (
  'auth.users.create.manage', 'auth.roles.create.manage',
  'auth.roles.update.manage', 'auth.roles.delete.manage',
  'ai.skill-create.manage', 'triage.acknowledgement.manage',
  'dependency.map.read', 'secrets.secret.use.manage',
  'notification.notification.send.manage'
);
--> statement-breakpoint
DELETE FROM "disabled_default_access_rule" WHERE "access_rule_id" IN (
  'auth.users.create.manage', 'auth.roles.create.manage',
  'auth.roles.update.manage', 'auth.roles.delete.manage',
  'ai.skill-create.manage', 'triage.acknowledgement.manage',
  'dependency.map.read', 'secrets.secret.use.manage',
  'notification.notification.send.manage'
);
--> statement-breakpoint
DELETE FROM "disabled_public_default_access_rule" WHERE "access_rule_id" IN (
  'auth.users.create.manage', 'auth.roles.create.manage',
  'auth.roles.update.manage', 'auth.roles.delete.manage',
  'ai.skill-create.manage', 'triage.acknowledgement.manage',
  'dependency.map.read', 'secrets.secret.use.manage',
  'notification.notification.send.manage'
);
--> statement-breakpoint
DELETE FROM "access_rule" WHERE "id" IN (
  'auth.users.create.manage', 'auth.roles.create.manage',
  'auth.roles.update.manage', 'auth.roles.delete.manage',
  'ai.skill-create.manage', 'triage.acknowledgement.manage',
  'dependency.map.read', 'secrets.secret.use.manage',
  'notification.notification.send.manage'
);
