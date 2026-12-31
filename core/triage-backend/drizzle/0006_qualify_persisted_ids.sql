-- Qualify the triage ids that are persisted (plugin-qualified ids, 1.0).
-- Every statement is idempotent: an already qualified value matches nothing.
--
-- 1. Acknowledgement / snooze fingerprints are `source:severity|source:severity`.
--    Each source id becomes `<pluginId>.issues`. Order inside is irrelevant
--    (the fingerprint is parsed into a map), so it is kept as it was.
UPDATE "triage_acknowledgements" SET "fingerprint" = COALESCE((
  SELECT string_agg(
    CASE regexp_replace(u.part, ':[a-z]+$', '')
      WHEN 'healthcheck' THEN 'healthcheck.issues'
      WHEN 'incident' THEN 'incident.issues'
      WHEN 'maintenance' THEN 'maintenance.issues'
      WHEN 'anomaly' THEN 'anomaly.issues'
      WHEN 'dependency' THEN 'dependency.issues'
      WHEN 'slo' THEN 'slo.issues'
      WHEN 'tracestream' THEN 'tracestream.issues'
      WHEN 'logstream' THEN 'logstream.issues'
      WHEN 'metricstream' THEN 'metricstream.issues'
      WHEN 'automation' THEN 'automation.issues'
      ELSE regexp_replace(u.part, ':[a-z]+$', '')
    END || substring(u.part from ':[a-z]+$'),
    '|' ORDER BY u.ord)
  FROM unnest(string_to_array("triage_acknowledgements"."fingerprint", '|')) WITH ORDINALITY AS u(part, ord)
), '') WHERE "fingerprint" <> '';
--> statement-breakpoint
UPDATE "triage_snoozes" SET "fingerprint" = COALESCE((
  SELECT string_agg(
    CASE regexp_replace(u.part, ':[a-z]+$', '')
      WHEN 'healthcheck' THEN 'healthcheck.issues'
      WHEN 'incident' THEN 'incident.issues'
      WHEN 'maintenance' THEN 'maintenance.issues'
      WHEN 'anomaly' THEN 'anomaly.issues'
      WHEN 'dependency' THEN 'dependency.issues'
      WHEN 'slo' THEN 'slo.issues'
      WHEN 'tracestream' THEN 'tracestream.issues'
      WHEN 'logstream' THEN 'logstream.issues'
      WHEN 'metricstream' THEN 'metricstream.issues'
      WHEN 'automation' THEN 'automation.issues'
      ELSE regexp_replace(u.part, ':[a-z]+$', '')
    END || substring(u.part from ':[a-z]+$'),
    '|' ORDER BY u.ord)
  FROM unnest(string_to_array("triage_snoozes"."fingerprint", '|')) WITH ORDINALITY AS u(part, ord)
), '') WHERE "fingerprint" <> '';
--> statement-breakpoint
-- 2. A user's saved Home scope.
UPDATE "triage_home_preferences" SET "scope" = 'navigation.starred' WHERE "scope" = 'starred';
--> statement-breakpoint
UPDATE "triage_home_preferences" SET "scope" = 'catalog.teams' WHERE "scope" = 'teams';
--> statement-breakpoint
-- 3. The wall-link view a dashboard link shows (its scope JSON is unchanged).
UPDATE "triage_wall_links" SET "view" = 'dashboards.dashboard' WHERE "view" = 'dashboard';
