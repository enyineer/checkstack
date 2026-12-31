---
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/slo-backend": patch
---

Embed widget fixes for the Backstage preview (P5):

- The entity-card Health widget and a new entity-section Health tile show the LINKED system's status (the same `resolveSystemStatus` the Systems list shows) and its checks summary, not a fleet count.
- New entity-section Health checks widget: each check with its human result and last run.
- No raw values reach a widget DTO: an incident's lifecycle and severity, a maintenance window's status and the SLO budget state render as human words ("Investigating", "In progress", "Breaching" / "Within budget"), and the one time a widget shows is a machine instant the host formats (`relative-time`), never an ISO string rendered as text. System ids are resolved to readable names.
