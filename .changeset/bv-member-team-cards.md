---
"@checkstack/auth-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/anomaly-frontend": patch
---

A plain team member now sees their team's channels and follows read-only under Settings > Profile > Your teams, as the docs describe (they cannot open the team's page, so the read-only cards were unreachable). Every environment list behind the health-check editor, stream environment fields, wall links, the catalog manager and the anomalies page is gated on the caller's access instead of firing a 403 for a team member without the global environment rule.
