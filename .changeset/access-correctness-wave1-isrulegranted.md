---
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/triage-common": patch
"@checkstack/triage-backend": patch
---

Rule checks in the incident, maintenance, SLO, health-check and triage packages now go through the shared `isRuleGranted`, so a higher level of the same resource (manage over operate over read) is honoured everywhere. The triage gate uses `teamActionForLevel` for the team action.
