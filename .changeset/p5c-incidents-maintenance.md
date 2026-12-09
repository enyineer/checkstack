---
"@checkstack/incident-common": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/maintenance-backend": minor
---

Incidents and maintenance each get one capability-gated index (`/incidents`, `/maintenance`) that lists, filters (`?system=`) and manages in place; management controls only show when you may manage at least one item. The Incidents sidebar entry shows an open-incident badge.

BREAKING CHANGES:

- The `incident.config` and `maintenance.config` routes are removed. `/incident/config`, `/incidents/config` and `/maintenance/config` redirect to the index. `incidentRoutes.routes.config` remains as a deprecated alias of `overview` and will be removed.
