-- Drop maintenance targets that point at a catalog system which no longer
-- exists. Deleting a system used to leave its `maintenance_systems` rows
-- behind (the junction has no FK into the catalog schema and nothing reacted to
-- the deletion); the plugin now removes them on the `catalog-system` tombstone,
-- this cleans up what accumulated before that.
--
-- The `systems` table lives in the `plugin_catalog` Postgres schema. The block
-- is guarded by to_regclass so a database where the catalog tables do not exist
-- yet (fresh install, or catalog's own chain not run before this one) is a
-- no-op, and the statement is dynamic because a static reference to a missing
-- relation fails at parse time. Windows themselves are kept (like an incident
-- left without systems); only the dangling junction rows go. Idempotent.
DO $$
BEGIN
  IF to_regclass('"plugin_catalog".systems') IS NOT NULL THEN
    EXECUTE 'DELETE FROM maintenance_systems WHERE system_id NOT IN (SELECT id FROM "plugin_catalog".systems)';
  END IF;
END $$;
