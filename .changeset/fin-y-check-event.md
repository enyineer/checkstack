---
"@checkstack/automation-backend-api": major
"@checkstack/automation-backend": patch
"@checkstack/automation-common": patch
"@checkstack/automation-frontend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/healthcheck-backend": patch
---

"Check an event" works for every trigger when you pick a system.

Incident and maintenance triggers always answered that the system "has nothing that this trigger could check", because the system's id was used as the id of the incident. The check now looks at the newest incident, maintenance window, anomaly or SLO of the system, and its messages name the system instead of showing an id. The editor also says "maintenance window", "anomaly" and "SLO" where it said "system".

BREAKING CHANGES: every automation outcome must declare `latestInstanceFor({ systemId, environmentId })`, which returns the entity id to check for a system, or `undefined` when there is none.
