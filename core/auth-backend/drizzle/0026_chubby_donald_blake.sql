ALTER TABLE "role" ADD COLUMN "access_chosen_at" timestamp;--> statement-breakpoint
-- An administrator who already took a public default away, or gave visitors a
-- permission in a release candidate, has chosen what visitors see. Keep it:
-- no grant changes here, and no later default is added to it.
UPDATE "role" SET "access_chosen_at" = now()
WHERE "id" = 'anonymous'
  AND (
    EXISTS (SELECT 1 FROM "disabled_public_default_access_rule")
    OR EXISTS (SELECT 1 FROM "role_capability" WHERE "role_id" = 'anonymous')
  );
