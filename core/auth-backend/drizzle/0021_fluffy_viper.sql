ALTER TABLE "user" ADD COLUMN "admin_set_password" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Backfill the bootstrap-password state (security re-check M4):
-- * every user whose admin-set password fingerprint is still recorded
--   (0020 recorded it for invites; no external link or directory role sync
--   has happened since). A password the user CHANGED from a session no longer
--   matches the fingerprint, but that session descends from the bootstrap
--   password, so the account stays in the bootstrap state;
-- * every invite from before 0020 (it recorded nothing): an admin-created user
--   who has never signed in (invited_pending) and has a password account.
UPDATE "user" AS u
SET "admin_set_password" = true
WHERE u."admin_password_fingerprint" IS NOT NULL
   OR (
     u."invited_pending" = true
     AND EXISTS (
       SELECT 1 FROM "account" AS a
       WHERE a."user_id" = u."id" AND a."provider_id" = 'credential'
     )
   );
