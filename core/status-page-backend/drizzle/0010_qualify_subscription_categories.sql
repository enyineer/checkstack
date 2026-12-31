-- Subscriber categories are now plugin-qualified ids declared by the plugin
-- that owns the notifications (`<pluginId>.<id>`), instead of the closed
-- incident | maintenance | health list. Rewrite the stored values in place, in
-- their original order. NULL (legacy "every category") is untouched, a value
-- already qualified (or unknown) is kept as is, so the statement is idempotent
-- and a no-op on a fresh database.
UPDATE "status_page_subscribers"
SET "categories" = ARRAY(
  SELECT CASE c
    WHEN 'incident' THEN 'incident.incident'
    WHEN 'maintenance' THEN 'maintenance.maintenance'
    WHEN 'health' THEN 'healthcheck.health'
    ELSE c
  END
  FROM unnest("categories") WITH ORDINALITY AS t(c, n)
  ORDER BY n
)
WHERE "categories" && ARRAY['incident', 'maintenance', 'health'];
