---
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/backstage-frontend": patch
---

Stop showing a record's raw id where its name belongs. Fallbacks such as `name ?? id` now show "Unknown person", "Unknown system", "Unknown stream" and similar wording, job and trace ids that must stay visible render through `IdText`, and a few labels that quoted an id (for example "Run 1a2b3c4d" and "Clean up <namespace>") now use plain words.
