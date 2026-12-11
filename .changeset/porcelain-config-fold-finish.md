---
"@checkstack/incident-common": major
"@checkstack/incident-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
---

The system hub's "View all" links (All incidents, All health checks, All SLOs) now open the global index pre-filtered to that system (`?system=<id>`, shown as a removable filter chip). The SLO and health check indexes also accept `?systemId=<id>` as an alias.

BREAKING CHANGES:
- `incidentRoutes.routes.config`, the deprecated alias of `incidentRoutes.routes.overview`, is removed from `@checkstack/incident-common`. `incident-backend` now links its palette commands to `overview`. The old `/incidents/config` and `/incident/config` URLs still redirect to `/incidents`.
