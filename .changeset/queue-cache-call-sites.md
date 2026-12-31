---
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/ingest-utils": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/outbound-proxy-backend": patch
"@checkstack/backend-api": patch
---

Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
