---
"@checkstack/catalog-common": patch
"@checkstack/problems-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/slo-common": patch
"@checkstack/anomaly-common": patch
"@checkstack/dependency-common": patch
"@checkstack/oncall-common": patch
"@checkstack/triage-common": patch
"@checkstack/logstream-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/tracestream-common": patch
---

Read procedures that the AI call assistant used to reach through its plugin allowlist now declare `callAssistant: true` in their contract `ai` block (opt-in, no behaviour change except `oncall.listUsableServiceSecrets`, which a call no longer offers: a phone call has no business listing secret names).
