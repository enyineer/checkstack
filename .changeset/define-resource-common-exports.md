---
"@checkstack/ai-common": major
"@checkstack/announcement-common": major
"@checkstack/anomaly-common": major
"@checkstack/api-docs-common": major
"@checkstack/auth-common": major
"@checkstack/automation-common": major
"@checkstack/cache-common": major
"@checkstack/catalog-common": major
"@checkstack/dashboards-common": major
"@checkstack/dependency-common": major
"@checkstack/gitops-common": major
"@checkstack/healthcheck-common": major
"@checkstack/incident-common": major
"@checkstack/integration-common": major
"@checkstack/integration-jira-common": major
"@checkstack/logstream-common": major
"@checkstack/maintenance-common": major
"@checkstack/metricstream-common": major
"@checkstack/navigation-common": major
"@checkstack/notification-common": major
"@checkstack/pluginmanager-common": major
"@checkstack/queue-common": major
"@checkstack/satellite-common": major
"@checkstack/script-packages-common": major
"@checkstack/secrets-common": major
"@checkstack/slo-common": major
"@checkstack/status-page-common": major
"@checkstack/telemetry-common": major
"@checkstack/tracestream-common": major
"@checkstack/triage-common": major
"@checkstack/usage-reporting-common": major
---

Declare access with `defineResource` / `defineAccessRule`. The hand-listed `*AccessRules` arrays are gone; the `*Access` and `*ResourceTypes` exports keep their names and values, and every rule id and resource type string is unchanged.

BREAKING CHANGES:
- The `<plugin>AccessRules` array exports are removed from every listed package. Register the plugin's resource with `env.registerResource(<plugin>Resource)`, or pass `flattenAccessRules(<plugin>Access)` to `env.registerAccessRules` for plain rules.
- The `isDefault` field on access rules is removed; use a `view` capability.
