---
"@checkstack/anomaly-frontend": patch
"@checkstack/auth-credential-backend": patch
"@checkstack/auth-github-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/embed-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-container-backend": patch
"@checkstack/ingest-utils": patch
"@checkstack/integration-webhook-frontend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/outbound-proxy-backend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/script-packages-store-postgres": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-backend-local": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/slo-frontend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/template-engine": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/updates-backend": patch
---

Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
