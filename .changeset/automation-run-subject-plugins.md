---
"@checkstack/catalog-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/slo-backend": patch
---

Mark the system, environment and group ids in automation trigger payloads and artifact types as entity references, so these triggers provide "this run's system" and `set_subject` can read the systems of an incident, maintenance, dependency or system artifact. Incident and maintenance outcomes declare that a run may be about several systems.

The incident templates *Open an incident when a system stays down* and *Open an incident when a system flaps* now skip a run when this run's system is in maintenance (an outcome condition on `maintenance.maintenance_starts` with target `subject: true`), instead of reading `health.system.in_maintenance`.
