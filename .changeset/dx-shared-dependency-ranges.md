---
"@checkstack/about-frontend": patch
"@checkstack/ai-backend": patch
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/backend": patch
"@checkstack/backend-api": patch
"@checkstack/cache-frontend": patch
"@checkstack/catalog-common": patch
"@checkstack/catalog-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/common": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-common": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/embed-frontend": patch
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/notification-common": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/problems-common": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/signal-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-common": patch
"@checkstack/status-page-frontend": patch
"@checkstack/storage-common": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/test-dom-setup": patch
"@checkstack/test-utils-backend": patch
"@checkstack/test-utils-frontend": patch
"@checkstack/theme-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-common": patch
"@checkstack/triage-frontend": patch
"@checkstack/ui": patch
"@checkstack/updates-frontend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/voice-common": patch
"@checkstack/voice-frontend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/backstage-frontend": patch
"@checkstack/healthcheck-browser-frontend": patch
"@checkstack/healthcheck-http-frontend": patch
"@checkstack/healthcheck-push-frontend": patch
"@checkstack/integration-webhook-frontend": patch
---

A new plugin always gets one copy of what it shares with the platform.

`react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.
