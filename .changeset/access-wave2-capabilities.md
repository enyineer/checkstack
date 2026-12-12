---
"@checkstack/automation-common": minor
"@checkstack/integration-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/logstream-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/tracestream-common": minor
"@checkstack/satellite-common": minor
"@checkstack/gitops-common": minor
"@checkstack/script-packages-common": minor
"@checkstack/secrets-common": minor
"@checkstack/integration-jira-common": minor
"@checkstack/automation-backend": minor
"@checkstack/integration-backend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/satellite-backend": minor
"@checkstack/gitops-backend": minor
"@checkstack/script-packages-backend": minor
"@checkstack/secrets-backend": minor
"@checkstack/integration-jira-backend": minor
---

Declare capabilities for automation, integration, telemetry, logstream, metricstream, tracestream, satellite, gitops, script-packages, secrets and Jira (`src/capabilities.ts` in each `*-common`, registered with `env.registerCapabilities` in each backend), each with a test that validates the registry and checks every access rule is claimed.

Scale and storage notes: no new state; capabilities are static declarations.
