ALTER TABLE "auth_account_link_intents" ADD COLUMN "binding_hash" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "admin_password_fingerprint" text;--> statement-breakpoint
-- Email becomes unique regardless of case. Resolve existing case variants
-- first: the oldest user of each lower(email) keeps the address; every later
-- one gets a unique, visibly marked address (`name+dup-<id>@domain`), loses the
-- verified flag and the invite linking window (an unverified duplicate must
-- never capture an auto-link), and an identity audit event records the old
-- address so an administrator can sort it out. No user, account or session is
-- deleted.
WITH ranked AS (
  SELECT "id", "email",
         row_number() OVER (
           PARTITION BY lower("email") ORDER BY "created_at", "id"
         ) AS rn
  FROM "user"
),
renamed AS (
  UPDATE "user" AS u
  SET "email" = CASE
        WHEN position('@' in r."email") > 0
          THEN regexp_replace(r."email", '@', '+dup-' || r."id" || '@')
        ELSE r."email" || '+dup-' || r."id"
      END,
      "email_verified" = false,
      "invited_pending" = false,
      "updated_at" = now()
  FROM ranked AS r
  WHERE u."id" = r."id" AND r.rn > 1
  RETURNING u."id", r."email" AS previous_email, u."email" AS new_email
)
INSERT INTO "auth_identity_audit_events" ("id", "created_at", "actor_id", "action", "target_user_id", "details")
SELECT gen_random_uuid()::text, now(), 'system', 'email-deduplicated', renamed."id",
       jsonb_build_object('previousEmail', renamed.previous_email, 'newEmail', renamed.new_email)
FROM renamed;--> statement-breakpoint
CREATE UNIQUE INDEX "user_email_lower_uidx" ON "user" USING btree (lower("email"));
