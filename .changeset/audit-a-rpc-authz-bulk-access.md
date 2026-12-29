---
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/triage-backend-api": patch
"@checkstack/catalog-backend": patch
"@checkstack/ai-backend": patch
"@checkstack/catalog-common": patch
"@checkstack/command-backend-api": patch
"@checkstack/navigation-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
---

Access checks over many items are complete, and bulk actions respect privacy.

- A bulk delete, resolve or close leaves out private items the caller has no team role on, also for a holder of the global rule, exactly as the action on a single item does. They are reported as forbidden.
- Lists of more than 500 items no longer come back empty: the access check asks in parts.
- When the access check itself fails, the call now fails with `SERVICE_UNAVAILABLE` instead of answering as if nothing were there. This includes every list a team can see parts of. `context.auth.listAccessibleObjectIds` and `context.auth.resolveReadScope` throw in that case, and so do the shared helpers `filterReadableObjectIds` and `filterCatalogIdsForCaller`. Run history, SLOs, dashboards, anomalies, incidents and maintenances of a system therefore show an error instead of an empty list.
- A request that names many systems is checked in one step instead of one call per system. Repeated ids count once, and a request that names more than 10,000 is refused.
