-- 1.0: anonymous visitors see nothing by default. These read rules used to be
-- `isPublic` defaults that the boot-time sync granted to the "anonymous" role
-- on every start. They are no longer public, so revoke the grants the old sync
-- wrote, once, on upgrade: an upgraded install ends up as locked down as a new
-- one. Admins who want guests to see data add the rules back to the Anonymous
-- role (Settings > Roles); the sync no longer re-adds them.
--
-- Only these exact read rules on the "anonymous" role are touched. Published
-- status pages, public dashboards (`dashboards.published.read`) and wall links
-- (`triage.wall.read`) stay public. The 60s anonymous-rules cache expires on
-- its own, so guests lose access within a minute of the upgrade.
DELETE FROM "role_access_rule"
WHERE "role_id" = 'anonymous'
  AND "access_rule_id" IN (
    'catalog.system.read',
    'catalog.group.read',
    'catalog.environment.read',
    'healthcheck.healthcheck.status.read',
    'incident.incident.read',
    'maintenance.maintenance.read',
    'slo.slo.read',
    'anomaly.anomaly_feed.read',
    'dependency.dependency.read'
  );
--> statement-breakpoint
-- "Admin removed this public default" markers are meaningless once the rule is
-- not a public default any more.
DELETE FROM "disabled_public_default_access_rule"
WHERE "access_rule_id" IN (
  'catalog.system.read',
  'catalog.group.read',
  'catalog.environment.read',
  'healthcheck.healthcheck.status.read',
  'incident.incident.read',
  'maintenance.maintenance.read',
  'slo.slo.read',
  'anomaly.anomaly_feed.read',
  'dependency.dependency.read'
);
