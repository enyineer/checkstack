---
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-frontend": minor
---

Add the Monitors > Anomalies page at `/anomalies` with Detected and Rules tabs and a landing count. New reads: `listAnomaliesPage` (keyset-paged feed), `getAnomalyCounts` and `listAnomalyRules`, each with `meta.ai`, plus anomaly tuning guidance for agents. A new index backs the paged feed.

State and scale: all reads come from the existing anomaly tables in Postgres; no new state.
