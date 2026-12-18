---
"@checkstack/problems-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/ai-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

The `core.resource.deleted` listener of each consumer is extracted into a testable `createResourceDeletedListener` (behaviour unchanged) and covered by unit tests for exact removal, type filtering and idempotent redelivery.
