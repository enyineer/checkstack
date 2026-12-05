# @checkstack/dashboards-backend

## 0.1.2

### Patch Changes

- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [664bcd2]
- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/ai-backend@0.13.0
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/automation-backend@0.13.3
  - @checkstack/catalog-backend@1.12.4
  - @checkstack/catalog-common@2.10.2
  - @checkstack/command-backend@0.3.8
  - @checkstack/dashboards-common@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies [d82df87]
  - @checkstack/ai-backend@0.12.2
  - @checkstack/automation-backend@0.13.2
  - @checkstack/catalog-backend@1.12.3

## 0.1.0

### Minor Changes

- 4df3788: AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

  Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

  BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.

- 4df3788: AI agents with browser tools and vision can check the dashboards they build. The new `dashboards.inspect` tool, and the applied result of `dashboards.propose`, return a text picture of the layout plus a `viewUrl`, a `signInUrl` and (for public dashboards) a `publicUrl`, with steps for checking a screenshot. The "Building dashboards" guidance now ends with that check.

  The sign-in page accepts `?returnTo=<path>` and opens that page after signing in (credential, custom-form and social sign-in). Only same-origin paths are followed. `@checkstack/auth-common` exports `AUTH_RETURN_TO_PARAM` and `signInPathReturningTo()`.

- 4df3788: Add system dashboards: Grafana-style dashboards built per catalog system. A 24-column drag-and-resize grid of panels, each fed by one or more queries against pluggable data sources and drawn by a pluggable visualization (time series with drag-to-zoom and legend stats, stat, gauge, bar gauge, table, logs, status and markdown text). Dashboards share a URL-driven time range (`?from=now-6h&to=now&refresh=30`) with quick ranges, custom ranges, zoom out and auto refresh, open panels full screen via `?viewPanel`, and export to and import from portable JSON. A "Service overview" starter template and a Dashboards card on the system page help you get started.

  Extensibility: `@checkstack/dashboards-common` defines the `DashboardDataSourceSlot` / `defineDashboardDataSource` and `DashboardVisualizationSlot` / `defineDashboardVisualization` contracts plus the time-series, table and logs data-frame model. Panel data is fetched in the browser by each contributing plugin's own client, so it is always authorized as the viewing user. The backend stores only layouts (`plugin_dashboards.dashboards`), filters every read to dashboards the caller may read on systems the caller may read, gates creation on managing the parent system (with team ownership), and deletes a system's dashboards when the system is deleted.

  Dashboards can also be **global** (no system): each query then picks its own system (`PanelQuery.systemId`). The start page becomes a configurable **home dashboard**: every start-page section is a **widget** (`dashboards.widget` panels, sized to their content) you can place on any dashboard, users pick their own home and admins set the organization-wide one (`getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard`, `setGlobalHomeDashboard`; stored in `plugin_dashboards.home_dashboards`), and customizing the built-in layout saves it as a global dashboard. Each dashboard has a **who can view** setting (`team`, `authenticated`, `roles` with `visibleRoleIds`, or `public`), enforced by the tested `canViewDashboard` on every read, with team ownership and grants managed from its settings. Public dashboards open at `/dashboards/public/<id>` without signing in via `getPublishedDashboard`, gated platform-wide by the new default-anonymous `dashboards.published.read` rule.

  In view mode, widgets size to their content row by row: panels side by side keep one shared height, empty widgets collapse, and nothing is re-packed out of the stored layout.

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [e70475a]
- Updated dependencies [422a2c4]
- Updated dependencies [f47e471]
- Updated dependencies [422a2c4]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [54bff58]
- Updated dependencies [4df3788]
  - @checkstack/ai-backend@0.12.1
  - @checkstack/ai-common@0.8.0
  - @checkstack/dashboards-common@0.1.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/automation-backend@0.13.1
  - @checkstack/catalog-backend@1.12.2
  - @checkstack/backend-api@0.37.1
  - @checkstack/catalog-common@2.10.1
  - @checkstack/command-backend@0.3.7
