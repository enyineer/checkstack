---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ai-common": patch
"@checkstack/announcement-common": patch
"@checkstack/anomaly-common": patch
"@checkstack/api-docs-common": patch
"@checkstack/automation-common": patch
"@checkstack/cache-common": patch
"@checkstack/catalog-common": patch
"@checkstack/dashboards-common": patch
"@checkstack/dependency-common": patch
"@checkstack/gitops-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-common": patch
"@checkstack/integration-common": patch
"@checkstack/integration-jira-common": patch
"@checkstack/logstream-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/navigation-common": patch
"@checkstack/notification-common": patch
"@checkstack/pluginmanager-common": patch
"@checkstack/queue-common": patch
"@checkstack/satellite-common": patch
"@checkstack/script-packages-common": patch
"@checkstack/secrets-common": patch
"@checkstack/slo-common": patch
"@checkstack/status-page-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/tracestream-common": patch
"@checkstack/triage-common": patch
"@checkstack/usage-reporting-common": patch
---

Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
