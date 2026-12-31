---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/slo-backend": patch
---

Every surface now shows the one resolved system status.

- The Systems list "Signals" health badge shows the row's resolved status (Down or Degraded) instead of the checks alone, so it matches the Status column. `SystemStateBadgesSlot` gains an optional `resolvedStatus` in its context.
- The Systems list reads health and triage for the same selected environment: `healthcheck.getBulkSystemHealthStatus` accepts an optional `environmentId`.
- `catalog.getSystemSituation` carries the resolved status in `reach.downstream[].status` (triage verdict read as the caller, overlaid on check health), so AI and MCP consumers see what the UI shows. The system page rail no longer overlays it again.
- The dashboards "Health status" panel's "System" row explains a verdict-driven status with its top issue ("Open incident: Checkout outage") instead of only a health override. Adds `verdictReason` to `@checkstack/triage-common`.
- Not breaking relative to 0.x (new in 1.0): a dashboard snapshot reader (`DashboardSnapshotReadArgs`) now receives `readIssues`, triage's issues read as the wall link's creator, and `TriageWallViewProvider.read` receives the same. The wall "Health status" panel resolves its verdict through it, so it is narrowed to the triage sources the link creator may read (it used to read triage through the service client). Custom readers and test fixtures must pass `readIssues`.
