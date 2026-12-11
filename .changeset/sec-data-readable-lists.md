---
"@checkstack/backend-api": minor
"@checkstack/anomaly-common": patch
"@checkstack/anomaly-backend": patch
"@checkstack/logstream-common": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-common": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-backend": patch
---

Limit two lists to what the caller can read.

- `anomaly.listAnomalyRules` lists per-system exceptions and open anomaly counts only for systems the caller can read; a check listed only because of an unreadable system is omitted.
- `listStreamsForPicker` (log, metric and trace streams) lists only the streams the caller can read; team-private streams no longer appear for a global reader without a team role, and a creator-only caller gets an empty list.

`@checkstack/backend-api` adds `resolveCallerReadScope({ context, rule })`, the `listFilter` read scope for handlers gated another way (e.g. `{ by: "type" }`).
