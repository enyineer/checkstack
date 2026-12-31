---
"@checkstack/integration-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/notification-frontend": patch
---

Connection and delivery tests report their outcome through the shared `ResultVerdictLine` (for example "Connection test failed: ..."). A failed integration connection test keeps its reason on the row.
