-- Provenance becomes provider-scoped with a single owner per (kind, name).
-- Before this migration every lookup was keyed by (kind, entity_name) alone,
-- so normally at most one row exists per name; duplicates only come from two
-- concurrent syncs inserting the same new entity. Resolve them so the unique
-- indexes can be built: keep the best row (a real object id over a `pending-`
-- placeholder, synced over error/orphaned, then the oldest) and drop the
-- provenance of the others. The objects themselves are NOT deleted: a dropped
-- row only stops tracking a duplicate object created by that race, which stays
-- in place and becomes editable in the UI. Sync history rows keep their data
-- (provenance_events.provenance_id is ON DELETE SET NULL).
DELETE FROM "provenance" AS p
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "provider_id", "kind", "entity_name"
    ORDER BY ("entity_id" LIKE 'pending-%') ASC,
             ("status" = 'synced') DESC,
             "created_at" ASC,
             "id" ASC
  ) AS rn
  FROM "provenance"
) AS ranked
WHERE p."id" = ranked."id" AND ranked.rn > 1;
--> statement-breakpoint
DELETE FROM "provenance" AS p
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "kind", "entity_name"
    ORDER BY ("status" = 'synced') DESC,
             "created_at" ASC,
             "id" ASC
  ) AS rn
  FROM "provenance"
  WHERE "entity_id" NOT LIKE 'pending-%'
) AS ranked
WHERE p."id" = ranked."id" AND ranked.rn > 1;
--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_provider_kind_name_unique" ON "provenance" USING btree ("provider_id","kind","entity_name");--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_owner_kind_name_unique" ON "provenance" USING btree ("kind","entity_name") WHERE "provenance"."entity_id" NOT LIKE 'pending-%';
