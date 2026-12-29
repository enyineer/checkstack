---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": patch
"@checkstack/slo-backend": patch
---

Taking a system off an incident ends the downtime the incident forced on its SLOs and refreshes the system's page right away. The `incident.incident.updated` hook names such systems in `removedSystemIds`.

Downtime that an earlier version left open for a system taken off an incident is not closed by the upgrade, because the time the system was taken off is not known. It closes with the next health recovery or incident change of that system.
