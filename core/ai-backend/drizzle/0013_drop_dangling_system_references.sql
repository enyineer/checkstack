-- Delete system-scoped memories that point at a catalog system which no longer
-- exists. Deleting a system used to leave its `ai_memory` rows behind (no FK
-- into the catalog schema, nothing reacted to the deletion); the plugin now
-- removes them when the catalog contributes the deletion, this cleans up what
-- accumulated before that. A memory has at most one system, so the whole row
-- goes (user-scoped memories have a NULL system_id and are never touched).
--
-- The `systems` table lives in the `plugin_catalog` Postgres schema. The block
-- is guarded by to_regclass so a database where the catalog tables do not exist
-- yet (fresh install, or catalog's own chain not run before this one) is a
-- no-op, and the statement is dynamic because a static reference to a missing
-- relation fails at parse time. Idempotent.
DO $$
BEGIN
  IF to_regclass('"plugin_catalog".systems') IS NOT NULL THEN
    EXECUTE 'DELETE FROM ai_memory WHERE system_id IS NOT NULL AND system_id NOT IN (SELECT id FROM "plugin_catalog".systems)';
  END IF;
END $$;
