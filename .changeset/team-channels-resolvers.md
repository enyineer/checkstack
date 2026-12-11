---
"@checkstack/catalog-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/anomaly-common": minor
---

Notification read checks answer for teams: catalog systems and groups through the team's own grants, the SLO digest and satellites through a current team manager holding the read rule. Anomaly alert types declare the anomaly feed rule as their read rule.
