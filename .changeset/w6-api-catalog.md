---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/dependency-common": minor
"@checkstack/dependency-backend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/navigation-common": minor
"@checkstack/command-common": minor
"@checkstack/command-backend": minor
"@checkstack/tips-common": minor
"@checkstack/theme-common": minor
"@checkstack/anomaly-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-common": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/metricstream-common": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/slo-backend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-backend": patch
"@checkstack/status-page-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/ai-backend": patch
---

1.0 API sweep of the catalog, dependency, triage, dashboards, navigation, command, theme and tips plugins: list reads are named `list*` everywhere, every id, list and free-text input is bounded and described, and the leftover compatibility re-exports are gone. Callers in other plugins were updated to the new names.

BREAKING CHANGES:

- @checkstack/catalog-common: renamed procedure `getSystems` -> `listSystems` (same input and output; AI tool `catalog.listSystems` is unchanged).
- @checkstack/catalog-common: renamed procedure `getGroups` -> `listGroups` (same input and output; AI tool `catalog.listGroups` is unchanged).
- @checkstack/catalog-common: renamed procedure `getViews` -> `listViews`.
- @checkstack/catalog-common: renamed procedure `getSystemContacts` -> `listSystemContacts` (AI tool `catalog.getSystemContacts` -> `catalog.listSystemContacts`).
- @checkstack/catalog-common: renamed procedure `getSystemLinks` -> `listSystemLinks` (AI tool `catalog.getSystemLinks` -> `catalog.listSystemLinks`).
- @checkstack/catalog-common: renamed procedure `getSystemGroups` -> `listSystemGroups` (AI tool `catalog.getSystemGroups` -> `catalog.listSystemGroups`).
- @checkstack/catalog-common: renamed procedure `getSystemEnvironments` -> `listSystemEnvironments` (AI tool `catalog.getSystemEnvironments` -> `catalog.listSystemEnvironments`). REST paths and oRPC envelope keys follow the procedure names, for example `/api/catalog/getSystems` is now `/api/catalog/listSystems`.
- @checkstack/catalog-common: inputs are now bounded. Ids are 1-200 characters; `description` on `createSystem`, `updateSystem` and `createEnvironment` is at most 10000 characters; `teamId` is at most 200; `addSystemContact.label` is at most 120 and `email` at most 320; `reorderGroups.orderedIds` has at most 1000 entries; `setSystemEnvironments.environmentIds` and `resolveEnvironments.environmentIds` have at most 500; `createView.name` follows the same 1-200 name rule as systems.
- @checkstack/dependency-common: renamed procedure `getDependencies` -> `listSystemDependencies` (input `{ systemId, direction }` unchanged).
- @checkstack/dependency-common: renamed procedure `getAllDependencies` -> `listDependencies` (AI tool `dependency.list` is unchanged).
- @checkstack/dependency-common: renamed procedure `getWarnings` -> `getBulkWarnings`; `systemIds` has at most 500 entries.
- @checkstack/dependency-common: inputs are bounded: ids 1-200 characters, `label` at most 500, `healthCheckRules` at most 100 cells, `saveNodePositions.positions` at most 5000 with finite `x` and `y`.
- @checkstack/dashboards-common: removed the deprecated re-exports of the time grammar (`resolveTimeExpression`, `resolveTimeRange`, `isRelativeTimeRange`, `TIME_RANGE_PRESETS`, `REFRESH_INTERVALS`, `describeTimeRange`, `pickGrain`, `zoomOutTimeRange`, `ResolvedTimeRange`, `TimeRangePreset`, `TimeExpressionSchema`, `TimeRangeSchema`, `RefreshIntervalSchema`, `TimeRange`). Import them from `@checkstack/common`.
- @checkstack/dashboards-common: dashboard, system and team ids in inputs are limited to 200 characters.
- @checkstack/triage-common: `searchWallLinkSystems` now defaults `limit` to 25 and `offset` to 0, and caps `offset` at 100000. System, environment, team and link ids in inputs are limited to 200 characters.
- @checkstack/triage-backend: renamed exported type `LegacySystemSignal` -> `SystemSignalInput` (`signalToDraft` is unchanged).
- @checkstack/command-common: `filterByAccessRules` takes an object (`{ items, userAccessRules, manageableTypes? }`) instead of positional arguments.
- @checkstack/command-common: removed the unused `CommandSchema` and `Command` exports.
- @checkstack/command-common: `search.query` is limited to 200 characters.
- @checkstack/tips-common: `reset.tipIds` has at most 500 entries.
- @checkstack/navigation-common: `clearFindabilityData` now returns `deletedRows` as an integer >= 0 (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.
