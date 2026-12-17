-- Drop Backstage component-to-system links that point at a catalog system which
-- no longer exists. Deleting a system used to leave its `backstage_entity_links`
-- rows behind (`system_id` is bare text, no FK into the catalog schema, and
-- nothing reacted to the deletion); the plugin now removes them on the
-- `catalog-system` tombstone, this cleans up what accumulated before that.
--
-- The `systems` table lives in the `plugin_catalog` Postgres schema. The block
-- is guarded by to_regclass so a database where the catalog tables do not exist
-- yet (fresh install, or catalog's own chain not run before this one) is a
-- no-op, and the statement is dynamic because a static reference to a missing
-- relation fails at parse time. Ignored (rejected) rows go too: a deny-list
-- entry for a system that is gone has nothing left to deny. Idempotent.
DO $$
BEGIN
  IF to_regclass('"plugin_catalog".systems') IS NOT NULL THEN
    EXECUTE 'DELETE FROM backstage_entity_links WHERE system_id NOT IN (SELECT id FROM "plugin_catalog".systems)';
  END IF;
END $$;
