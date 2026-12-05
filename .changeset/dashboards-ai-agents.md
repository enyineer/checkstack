---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-common": minor
"@checkstack/metricstream-common": minor
"@checkstack/logstream-common": minor
"@checkstack/tracestream-common": minor
"@checkstack/slo-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/announcement-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/slo-frontend": patch
---

AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.
