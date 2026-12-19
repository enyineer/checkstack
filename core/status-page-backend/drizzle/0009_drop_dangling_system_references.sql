-- Remove deleted catalog systems from status page subscriber filters.
-- `system_ids` narrows a subscription; NULL or empty means "all systems the
-- page surfaces". Deleting a system used to leave its id in every filter that
-- named it; the plugin now cleans up on deletion, this cleans up what
-- accumulated before that.
--
-- A subscriber whose filter named ONLY deleted systems must not end up with an
-- empty filter (that would widen the subscription to every system), so the row
-- is deleted instead; one that also named live systems keeps just those.
--
-- The `systems` table lives in the `plugin_catalog` Postgres schema. The block
-- is guarded by to_regclass so a database where the catalog tables do not exist
-- yet is a no-op, and the statements are dynamic because a static reference to
-- a missing relation fails at parse time. Idempotent.
DO $$
BEGIN
  IF to_regclass('"plugin_catalog".systems') IS NOT NULL THEN
    EXECUTE $q$
      DELETE FROM status_page_subscribers s
      WHERE cardinality(s.system_ids) > 0
        AND NOT EXISTS (
          SELECT 1 FROM unnest(s.system_ids) AS ref(id)
          WHERE ref.id IN (SELECT id FROM "plugin_catalog".systems)
        )
    $q$;
    EXECUTE $q$
      UPDATE status_page_subscribers s
      SET system_ids = ARRAY(
        SELECT ref.id FROM unnest(s.system_ids) WITH ORDINALITY AS ref(id, ord)
        WHERE ref.id IN (SELECT id FROM "plugin_catalog".systems)
        ORDER BY ref.ord
      )
      WHERE cardinality(s.system_ids) > 0
        AND EXISTS (
          SELECT 1 FROM unnest(s.system_ids) AS ref(id)
          WHERE ref.id NOT IN (SELECT id FROM "plugin_catalog".systems)
        )
    $q$;
  END IF;
END $$;
