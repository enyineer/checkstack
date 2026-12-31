---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/slo-backend": patch
---

A missed SLO no longer changes what visitors see on a public status page. An SLO is an internal target: the service may work fine while the month's target is already missed. Public pages now show checks, incidents, maintenance and the dependencies behind them; missed SLOs, anomalies, stream alerts and failed automations stay on the signed-in pages.

A problem kind says so itself with the new `countsForVisitors` of `defineTriageIssueKind`. A kind that leaves it out stays internal.
