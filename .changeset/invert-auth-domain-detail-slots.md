---
"@checkstack/auth-frontend": major
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/healthcheck-frontend": minor
---

`auth-frontend` no longer depends on `@checkstack/incident-common`, `@checkstack/maintenance-common` or `@checkstack/healthcheck-common`. Following the dependency-direction rule, the "who can change this" indicator on the incident, maintenance and health-check detail pages is now contributed by the owning plugin instead of by auth. `incident-frontend`, `maintenance-frontend` and `healthcheck-frontend` fill their own `IncidentDetailsSlot`, `MaintenanceDetailsSlot` and `HealthCheckConfigDetailsSlot` with auth's `ResourceManagedBy`, keyed on their own `*ResourceTypes` constant. Behaviour is unchanged for a normal install.

BREAKING CHANGES:
- the slot extension ids changed from `auth.incident.access-meta`, `auth.maintenance.access-meta` and `auth.healthcheck.config-access-meta` to `incident.access-meta`, `maintenance.access-meta` and `healthcheck.config-access-meta`. Anything that looked these extensions up by id must use the new ids. The indicator now appears only when the owning domain frontend is loaded, which is always the case when its detail page exists.
