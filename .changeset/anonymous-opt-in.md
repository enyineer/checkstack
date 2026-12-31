---
"@checkstack/catalog-common": major
"@checkstack/healthcheck-common": major
"@checkstack/incident-common": major
"@checkstack/maintenance-common": major
"@checkstack/slo-common": major
"@checkstack/anomaly-common": major
"@checkstack/dependency-common": major
"@checkstack/auth-backend": major
"@checkstack/signal-common": minor
"@checkstack/signal-backend": major
"@checkstack/backend": patch
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/command-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/frontend-api": patch
---

Visitors who are not signed in see nothing by default: guest access is opt-in
through the Anonymous role. Guests get a sign-in card on Home, the sidebar
hides Settings when the visitor can open no settings page, and the
organization's default environment is only looked up by visitors who may read
environments. The command palette shows a guest only the commands whose rules
the Anonymous role holds (a command without rules is never offered to guests),
and "Manage SLOs" now requires the SLO read rule. `isNavEntryVisible` (sidebar,
settings nav and the palette's page results) hides an entry with neither an
`accessRule` nor an `isVisible` predicate from guests, since such pages need
an account.

BREAKING CHANGES:
- The read rules for systems, groups, environments, health check status,
  incidents, maintenances, SLOs, anomalies and dependencies are no longer
  public defaults. The Anonymous role no longer gets them automatically, and an
  auth migration removes the grants the old default wrote, once. Add them back
  to the Anonymous role to let guests see that data. Published status pages,
  public dashboards and wall links stay public.
- Anonymous signal sockets only receive broadcasts whose signal declares an
  `accessRule` (new optional field on `createSignal`) that the Anonymous role
  holds. A signal without one no longer reaches anonymous visitors. The
  health check, incident, maintenance, catalog, SLO, anomaly and dependency
  data signals declare their read rule.
- The Explore > Signals and Settings > Queue and cache sidebar entries are only
  listed for visitors who can read them (`canSeeSignalsExplorer` in
  `@checkstack/telemetry-common`).
