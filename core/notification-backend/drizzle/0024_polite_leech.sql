-- Two people never share an active address. Where an earlier release let two do
-- so, the newest proof stays active; the others are paused until confirmed.
UPDATE "notification_personal_identities" AS x
SET "status" = 'paused', "reason" = 'reconfirm',
    "updated_at" = date_trunc('milliseconds', now() AT TIME ZONE 'utc')
FROM (
  SELECT "user_id", "strategy_qualified_id", row_number() OVER (
    PARTITION BY "strategy_qualified_id", "address_key"
    ORDER BY "verified_at" DESC NULLS LAST, "updated_at" DESC, "user_id"
  ) AS rn
  FROM "notification_personal_identities" WHERE "status" = 'active'
) AS r
WHERE x."user_id" = r."user_id"
  AND x."strategy_qualified_id" = r."strategy_qualified_id"
  AND r.rn > 1;
--> statement-breakpoint
CREATE UNIQUE INDEX "notification_personal_identities_active_uq" ON "notification_personal_identities" USING btree ("strategy_qualified_id","address_key") WHERE "notification_personal_identities"."status" = 'active';