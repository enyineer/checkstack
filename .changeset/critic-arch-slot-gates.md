---
"@checkstack/frontend-api": major
"@checkstack/catalog-common": major
"@checkstack/telemetry-common": major
"@checkstack/dashboards-common": major
"@checkstack/automation-frontend": major
"@checkstack/common": minor
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
---

Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

BREAKING CHANGES:
- `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
- `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
- `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
- `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
- `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

`@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.
