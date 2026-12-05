# @checkstack/dashboards-frontend

## 0.1.1

### Patch Changes

- Updated dependencies [664bcd2]
  - @checkstack/auth-frontend@0.20.0
  - @checkstack/auth-common@0.21.0
  - @checkstack/catalog-common@2.10.2
  - @checkstack/dashboards-common@0.1.1

## 0.1.0

### Minor Changes

- 4df3788: Dashboards get freely sized widgets and layout elements.

  - Widgets keep the size you give them. `WidgetPanelOptionsSchema` adds `height` (`auto` fits the content, `fixed` keeps the resized height and scrolls inside); resizing a widget's height in edit mode switches it to `fixed`, and a **Fit / Fixed** toggle in its edit header switches back. Widgets can be resized down to 4 of 24 columns.
  - New built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) panels, added from a single **Add** menu (Panel, Widget, Section header, Divider).
  - `DashboardVisualizationMetadata` adds optional `minSize` and `chrome: "card" | "none"`; chromeless visualizations render straight onto the dashboard. `VisualizationProps` adds optional `title` and `description`.
  - The shared Tailwind preset (`@checkstack/frontend`) now includes `@tailwindcss/container-queries`, so components can lay out for their container (`@container`, `@md:...`).
  - The start-page widgets (system health, recent activity, welcome tip, announcements, upcoming maintenance) adapt to their widget's width, from full page to a sixth. `SectionHeader` wraps its actions under the title instead of squeezing it, and `TerminalFeed` truncates its title and tightens its text in narrow containers.

- 4df3788: Add system dashboards: Grafana-style dashboards built per catalog system. A 24-column drag-and-resize grid of panels, each fed by one or more queries against pluggable data sources and drawn by a pluggable visualization (time series with drag-to-zoom and legend stats, stat, gauge, bar gauge, table, logs, status and markdown text). Dashboards share a URL-driven time range (`?from=now-6h&to=now&refresh=30`) with quick ranges, custom ranges, zoom out and auto refresh, open panels full screen via `?viewPanel`, and export to and import from portable JSON. A "Service overview" starter template and a Dashboards card on the system page help you get started.

  Extensibility: `@checkstack/dashboards-common` defines the `DashboardDataSourceSlot` / `defineDashboardDataSource` and `DashboardVisualizationSlot` / `defineDashboardVisualization` contracts plus the time-series, table and logs data-frame model. Panel data is fetched in the browser by each contributing plugin's own client, so it is always authorized as the viewing user. The backend stores only layouts (`plugin_dashboards.dashboards`), filters every read to dashboards the caller may read on systems the caller may read, gates creation on managing the parent system (with team ownership), and deletes a system's dashboards when the system is deleted.

  Dashboards can also be **global** (no system): each query then picks its own system (`PanelQuery.systemId`). The start page becomes a configurable **home dashboard**: every start-page section is a **widget** (`dashboards.widget` panels, sized to their content) you can place on any dashboard, users pick their own home and admins set the organization-wide one (`getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard`, `setGlobalHomeDashboard`; stored in `plugin_dashboards.home_dashboards`), and customizing the built-in layout saves it as a global dashboard. Each dashboard has a **who can view** setting (`team`, `authenticated`, `roles` with `visibleRoleIds`, or `public`), enforced by the tested `canViewDashboard` on every read, with team ownership and grants managed from its settings. Public dashboards open at `/dashboards/public/<id>` without signing in via `getPublishedDashboard`, gated platform-wide by the new default-anonymous `dashboards.published.read` rule.

  In view mode, widgets size to their content row by row: panels side by side keep one shared height, empty widgets collapse, and nothing is re-packed out of the stored layout.

### Patch Changes

- 4df3788: AI agents (the chat assistant and MCP clients) can now build and edit dashboards. `dashboards.getBuildingBlocks` describes the grid, every visualization with its options schema, every registered data source with its query schema, an example query and the tools that find its ids, and the widgets. `dashboards.propose` validates a whole draft (panel types, options, queries, widget ids, grid bounds and overlaps), shows a layout picture and a per-panel diff for review, and creates or updates the dashboard through the contract on approval. A "Building dashboards" guidance section teaches the discover, draft, propose flow and layout conventions.

  Each dashboard data source's query schema now lives in its plugin's `*-common` package as a `DashboardDataSourceSpec` (`defineDashboardDataSourceSpec`), shared by the frontend and registered by the backend through the new `dashboardBuildingBlocksExtensionPoint`. Built-in visualization option schemas moved to `@checkstack/dashboards-common`.

  BREAKING CHANGES: `defineDashboardDataSource` now takes `{ spec, icon, defaultQuery, describeQuery, useQueryData, editor | loadEditor }`; move `pluginMetadata`, `id`, `label`, `description`, `produces` and `querySchema` into a spec in your `*-common` package. `createDashboard` and `updateDashboard` are no longer projected as AI tools; agents use `dashboards.propose`.

- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
- Updated dependencies [4df3788]
  - @checkstack/dashboards-common@0.1.0
  - @checkstack/ui@1.36.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/auth-frontend@0.19.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/catalog-common@2.10.1
