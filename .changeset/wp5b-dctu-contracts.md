---
"@checkstack/ai-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/command-backend": major
"@checkstack/command-backend-api": major
"@checkstack/command-common": major
"@checkstack/dashboards-backend": major
"@checkstack/dashboards-backend-api": major
"@checkstack/dashboards-common": major
"@checkstack/dashboards-frontend": major
"@checkstack/dependency-backend": patch
"@checkstack/embed-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/navigation-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/theme-backend": patch
"@checkstack/tips-backend": major
"@checkstack/tips-backend-api": major
"@checkstack/tips-common": major
"@checkstack/tips-frontend": major
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/usage-reporting-backend": major
"@checkstack/usage-reporting-backend-api": major
"@checkstack/usage-reporting-common": major
"@checkstack/usage-reporting-frontend": major
---

Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

BREAKING CHANGES:

- Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
- Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
- Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
- Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
- Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.
