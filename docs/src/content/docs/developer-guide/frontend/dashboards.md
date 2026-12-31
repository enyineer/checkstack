---
title: "Dashboard data sources and visualizations"
description: "How the dashboards plugin is built and how your plugin contributes a data source, visualization or widget to dashboards."
---

Dashboards are extended entirely through two frontend slots in `@checkstack/dashboards-common`: a **data source** slot (where panel data comes from) and a **visualization** slot (how a panel draws it). The dashboards plugin owns neither your data nor your charts, so a domain plugin adds both without the dashboards plugin importing it, keeping dependencies pointed from the specific plugin to the general one (see [packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)).

## Architecture

- `@checkstack/dashboards-backend` stores dashboard **layouts only** (`plugin_dashboards.dashboards`: title, tags, panels, settings and visibility). It never queries domain data. Home pins live in `plugin_dashboards.home_dashboard_pins` (`scope`, `dashboard_id`, `position`), keyed `global` (the default pins for everyone) or `user:<id>`, and cascade when a dashboard is deleted. `plugin_dashboards.home_pin_lists` holds one row per user who has their own list, so an empty own list is told apart from "never pinned" (which follows the default pins). A deleted user's pins are removed through `env.onUserDeleted`.
- Panel data is fetched **in the browser**, by the contributing plugin's own RPC client. Queries therefore run with the viewing user's permissions, through the same authorization as the plugin's own pages.
- Built-in visualizations (time series, stat, gauge, bar gauge, table, logs, status, text) register through the same slot third-party plugins use.
- A dashboard either belongs to a catalog system or is **global** (`systemId: null`). The backend deletes a system's dashboards when the system is deleted (an `onEntityChanged` subscription on the catalog system entity).
- On a global dashboard each query names its own system (`PanelQuery.systemId`). The panel resolves the query context's `systemId` from the query first, then the dashboard, so data sources keep receiving one system id.
- Home shows the caller's pinned dashboards below the triage list (see [triage](/checkstack/developer-guide/backend/triage/)): the plugin fills `HomeSectionSlot` with the `pinned-dashboards` section (order 520 in the lower band), which renders each pin inline with `DashboardView` in the `pinned` variant. Guests see nothing from it. Home shows no dashboard until the user (or an admin, for everyone) pins one.

## Widgets

Every `DashboardSlot` section (welcome, system health, announcements, upcoming maintenance, recent activity, and any section your plugin adds) is also a **widget**: a panel of type `dashboards.widget` with `options.widgetId` set to the slot extension id. Widgets take no queries and load their own data. The System health widget makes one read, `triage.getIssues({ scope: "all" })`, and renders the groups as returned. Describe your section with `title`, `description`, `icon` and `defaultSize` in its `DashboardSlot` metadata to label it in the widget picker (see [extension points](/checkstack/developer-guide/frontend/extension-points/)).

In view mode a widget is chromeless. Its height is `options.height`: `auto` (the default) sizes the cell to the content, keeping side-by-side panels aligned row by row, and a widget that renders nothing takes no space; `fixed` keeps the height the user resized it to and scrolls inside. Resizing a widget's height in edit mode switches it to `fixed`; the **Fit** / **Fixed** toggle in its edit header switches back. In edit mode it is a dashed card with a drag handle at its stored size. Widgets can be resized down to 4 of the 24 columns.

### Make your widget responsive

A widget can be placed at any width, from the full page down to a sixth of it, so lay it out for **its own width, not the window's**. The widget cell is a CSS size container, and the [`@tailwindcss/container-queries`](https://github.com/tailwindlabs/tailwindcss-container-queries) plugin is part of the shared Tailwind preset. Use container variants (`@sm:`, `@md:`, `@2xl:`, ...) instead of viewport breakpoints (`sm:`, `md:`). Mark your section's root as a container too, so it also adapts outside a dashboard:

```tsx
export const MySection: React.FC = () => (
  <section className="@container">
    <SectionHeader title="Queues" />
    {/* One column in a narrow widget, two from 42rem of widget width. */}
    <div className="grid gap-[var(--d-gap)] @2xl:grid-cols-2">{cards}</div>
  </section>
);
```

Let long titles truncate (`min-w-0 truncate`), let action rows wrap (`flex-wrap`), and hide decorative icons below a container size (`hidden @[16rem]:flex`). `SectionHeader` and `TerminalFeed` from `@checkstack/ui` already do this.

## Who can view a dashboard

Visibility is decided by one pure function, `canViewDashboard`, pinned by `read-access.test.ts`:

| `visibility` | Who can view, besides teams with a grant and global managers |
|--------------|-------------------------------------------------------------|
| `team` | Nobody else |
| `authenticated` | Signed-in users with `dashboards.dashboard.read` |
| `roles` | Signed-in users with the read rule and one of `visibleRoleIds` |
| `public` | Everyone above, plus visitors who are not signed in (needs `dashboards.published.read` on the anonymous role, granted by default until an administrator chooses what visitors see; panel data needs the anonymous role to hold each panel's read rule, which it does not by default) |

`filterDashboardsForCaller` applies it to every read (`listDashboards`, `listDashboardsForSystem`, `getDashboard`, `getHomePins`) and additionally requires read access to the dashboard's system, if it has one. Public dashboards are served to anonymous visitors by `getPublishedDashboard` at `/dashboards/public/<id>`, without the app chrome. Panels still load with the viewer's own permissions, so an anonymous visitor only sees panel data the anonymous role may read.

## Data frames

Data sources return **frames**, and visualizations consume them. There are three frame kinds:

```ts
interface TimeSeriesFrame {
  kind: "timeseries";
  series: Array<{
    id: string;
    name: string;
    unit?: DashboardUnit; // "ms", "percent", "bytes", "reqps", ...
    points: Array<{ t: number; v: number | null }>; // epoch ms; null = gap
    otherCount?: number; // set on the sum of the rest: how many it stands for
  }>;
  notice?: string;
}

interface TableFrame {
  kind: "table";
  columns: Array<{ key: string; label: string; type: "string" | "number" | "time" | "status"; unit?: DashboardUnit; labelKey?: string }>;
  rows: Array<Record<string, string | number | null>>;
  notice?: string;
}

interface LogsFrame {
  kind: "logs";
  entries: Array<{ id: string; ts: number; level: LogLevel; message: string; attributes?: Record<string, string>; omittedAttributes?: number; traceId?: string }>;
  notice?: string;
}
```

A state always has the column type `status`, never `string`: the panels then draw its sign and color. When the general word ("Degraded") says too little, `labelKey` names the row field with the word to show instead. The SLO data source uses it to say "SLO missed":

```ts
const columns = [
  { key: "objective", label: "SLO", type: "string" },
  { key: "status", label: "Status", type: "status", labelKey: "statusText" },
];
const rows = [{ objective: "99.9% over 30 days", status: "degraded", statusText: "SLO missed" }];
```

A data source never cuts data silently. Set `notice` to one sentence when the frame does not cover everything ("Newest 100 lines shown, there are older ones."), and every visualization shows it under its content. When you split a metric into more series than you return, sum the rest into one series with `otherCount`: it is drawn gray, and the panel reads "9 of 14 shown, the rest is in Other.".

A wall screen gets at most 300 points per series. The server merges the points of a longer series and sets `merged` on it: each point is the mean of `merged.size` original points, and `merged.reduced` holds the exact total, maximum and so on. Use `reduceSeries` instead of adding up `points` yourself, so your figures stay right.

A `status` column holds `"healthy" | "degraded" | "unhealthy" | "unknown" | "maintenance"`; the Status visualization renders it as health tiles. Pure helpers such as `reduceSeries({ series, reducer })`, `framesToTable` and `applyLegend` are exported for reuse.

## Contributing a data source

A data source has two halves:

- A **spec** in your `*-common` package: id, label, description, the frames it produces, the zod query schema and an AI guide. The frontend renders from it, and your backend registers the same object so AI agents can discover and validate it (see [AI agents](#ai-agents)).
- The **frontend part**: a React hook that runs the query and a query editor.

```ts
// foo-common/src/dashboard-data-source.ts
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { pluginMetadata } from "./plugin-metadata";

export const FooQuerySchema = z.object({
  queueId: z.string().default(""),
  metric: z.enum(["depth", "age"]).default("depth"),
});
export type FooQuery = z.infer<typeof FooQuerySchema>;

export const fooDataSourceSpec = defineDashboardDataSourceSpec<FooQuery>({
  plugin: pluginMetadata,
  id: "queues", // stored as "foo.queues"
  label: "Queues",
  description: "Queue depth and message age",
  produces: ["timeseries"],
  // Raise the version with a migration step when FooQuerySchema changes shape.
  query: new Versioned({ version: 1, schema: FooQuerySchema }),
  requiredFields: ["queueId"],
  // The capabilities a viewer needs, for the editor's public access warning.
  requiredCapabilities: ["foo.view"],
  ai: {
    useFor: "Backlog of a message queue over time.",
    howToFill: "queueId: from {{tool:foo.listQueues}}. metric: depth (messages) or age (seconds).",
    exampleQuery: { queueId: "<queue id>", metric: "depth" },
    visualizations: ["dashboards.timeseries", "dashboards.stat"],
  },
});
```

`ai.exampleQuery` is typed as `FooQuery`, so an example naming a field the query does not have does not compile.

### Stored queries are versioned

A panel stores the query document your data source defined, so changing the schema of `query` can break saved dashboards. Every stored query carries the version it was written at in a reserved `$v` key (an unstamped document, written before versioning, is version 1), and every write stamps the current `query.version`. To change the shape, raise the version and add a synchronous step to `migrations`:

```ts
import { migrationChain, Versioned } from "@checkstack/common";
import { z } from "zod";

// The new shape: `metric` is now called `measure`.
const FooQuerySchemaV2 = z.object({
  queueId: z.string().default(""),
  measure: z.enum(["depth", "age"]).default("depth"),
});

const fooDataSourceSpec = defineDashboardDataSourceSpec<z.infer<typeof FooQuerySchemaV2>>({
  // ...
  query: new Versioned({
    version: 2,
    schema: FooQuerySchemaV2,
    migrations: migrationChain<FooQuery>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "Rename metric to measure",
      migrate: ({ metric, ...rest }) => ({ ...rest, measure: metric }),
    }),
  }),
});
```

The browser, the wall-screen reader and AI draft validation all migrate a stored query forward before its schema parses it. A document newer than the spec (after a rollback) is parsed as is. Visualization options work the same way: `options` is a `Versioned` too. A `Versioned` fails at module load when its version is above 1 and the chain does not reach it.

Put the result of `defineDashboardDataSource` in your frontend plugin's `extensions`:

```ts
import { extensionScope } from "@checkstack/frontend-api";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import { fooDataSourceSpec, type FooQuery } from "@acme/foo-common";

// Pass `FooQuery` explicitly: a schema with .default()s does not infer it.
export const fooDataSource = defineDashboardDataSource<FooQuery>({
  scope: extensionScope({ plugin: pluginMetadata }), // mints "<pluginId>.<id>.dataSource"
  spec: fooDataSourceSpec,
  icon: ListOrdered,
  defaultQuery: () => ({ queueId: "", metric: "depth" }),
  describeQuery: (q) => `${q.metric} of ${q.queueId || "all queues"}`,
  // What `useQueryData` and the editor read. Optional, never gating: the source
  // stays registered for every caller (a stored panel must still resolve it),
  // and a panel whose read is denied renders "No access".
  optionalReads: [FooApi.contract.getQueueHistory, FooApi.contract.listQueues],
  useQueryData: useFooQueryData,
  loadEditor: () => import("./FooQueryEditor").then((m) => ({ default: m.FooQueryEditor })),
});
```

The hook receives the parsed query, a context and an `enabled` flag, and returns a `DataSourceQueryResult`, which is a `GatedRead<DataFrame[]>`. The panel renders `denied` as "No access", `error` as the error badge, and only a `ready` result as data (or "No data"), so a failed or refused read never shows as an empty chart. Map the read with `mapRead` (or combine several with `mergeReads`):

```ts
import { mapRead, usePluginClient } from "@checkstack/frontend-api";
import type { DataSourceUseQueryDataArgs, DataSourceQueryResult } from "@checkstack/dashboards-common";

export function useFooQueryData({ query, context, enabled }: DataSourceUseQueryDataArgs<FooQuery>): DataSourceQueryResult {
  const client = usePluginClient(FooApi);
  const history = client.getQueueHistory.useGatedQuery(
    {
      systemId: context.systemId,
      queueId: query.queueId,
      from: context.timeRange.from,
      to: context.timeRange.to,
      maxPoints: context.maxDataPoints,
    },
    { enabled: enabled && query.queueId !== "", keepPrevious: true },
  );
  return mapRead(history, (data) => [toFrame({ data, metric: query.metric })]);
}
```

Rules for data sources:

- **Always use your plugin's own client** (`usePluginClient`). Never call a privileged or service path: the panel must show only what the viewer may read.
- **Respect `enabled`.** It is false for hidden queries and for panels not yet scrolled into view.
- **Use the context.** `timeRange` is shared by every panel and changes on refresh; `maxDataPoints` scales with panel width, so pick your bucket size from it.
- **Keep transforms pure** (a `*.logic.ts` with tests) and the hook thin.
- **Scope pickers to `systemId`.** The query editor receives `{ systemId, query, onChange }`; offer only the streams or checks linked to that system.
- For fan-out (one call per selected item), use `useGatedQueries({ reads: client.getQueueHistory.procedure, queries })` with query keys under your plugin id, for example `[["foo"], "dashboards", ...]`, so your plugin's mutations still invalidate them, and merge the reads with `mergeReads({ reads, combine })`.
- **Declare the reads** as `optionalReads` on `defineDashboardDataSource` (see [Declaring what a contribution reads](/checkstack/developer-guide/frontend/extension-points/#declaring-what-a-contribution-reads)).

## Contributing a visualization

A visualization is a component that receives frames, its options, and its pixel size:

```tsx
import { Versioned } from "@checkstack/common";
import { defineDashboardVisualization } from "@checkstack/dashboards-common";
import { Network } from "lucide-react";

export const topologyVisualization = defineDashboardVisualization({
  scope: extensionScope({ plugin: pluginMetadata }),
  id: "topology", // panel type "foo.topology"
  label: "Topology",
  description: "Queues and consumers as a graph",
  icon: Network,
  acceptsQueries: true,
  accepts: ["table"],
  // TopologyOptionsSchema: z.object({ direction: z.enum(["LR", "TB"]).default("LR") })
  options: new Versioned({ version: 1, schema: TopologyOptionsSchema }),
  defaultOptions: { direction: "LR" },
  defaultSize: { w: 12, h: 10 },
  OptionsEditor: TopologyOptionsEditor, // { options, onChange }
  load: () => import("./TopologyViz").then((m) => ({ default: m.TopologyViz })),
});
```

`defaultOptions` is typed as the INPUT of the `options` schema (a field with a schema default may be left out), so a default the schema would reject, such as `{ direction: "up" }`, is a compile error. Put the options schema in your `*-common` package so the backend can describe the same options to AI agents.

Build an `OptionsEditor` from the shared `@checkstack/ui` primitives the built-in editors use, so every panel's options look and behave the same: `FieldGroup` for a titled group, `FormRow` (with `size="sm"`) for a labeled row with a hint and an inline error, `NumberInput` for numbers (it commits on blur or Enter and shows a unit), `SegmentedControl` for a short choice and `Toggle` for a switch.

```tsx
<FieldGroup title="Layout">
  <FormRow label="Columns" htmlFor="topology-columns" size="sm">
    <NumberInput
      id="topology-columns"
      value={options.columns}
      onValueChange={(columns) => {
        if (columns !== null) onChange({ ...options, columns });
      }}
      min={1}
      max={12}
      integer
    />
  </FormRow>
</FieldGroup>
```

The component gets `VisualizationProps`: `{ frames, options, width, height, timeRange, onTimeRangeChange?, title?, description? }`. `title` and `description` are the panel's own, for visualizations that draw them themselves. Call `onTimeRangeChange` to let the user zoom the dashboard from your chart. Give every field of the `options` schema a default, so old or partial panels keep rendering.

Three optional metadata fields shape the panel around it:

- `minSize: { w, h }`: the smallest grid size it can be resized to (default 2 x 2).
- `contentHeight`: how tall your content is, for screens where panels stand in one column (a phone). `"auto"` for a list, table or text that can shrink and scroll (`min-h-0 overflow-auto` on its root), or a function `({ frames, options, width }) => number` for a drawing with fixed proportions. Leave it out for a chart: the panel then keeps its height.
- `chrome: "none"`: render without the bordered card and title header, straight onto the dashboard. Use it for layout elements; the built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) do, drawing the panel title themselves. In edit mode a chromeless panel gets a dashed outline and is dragged by its whole body. The panel editor only swaps a chromeless visualization with other chromeless ones.

Visualizations must follow the [performance rules](/checkstack/developer-guide/frontend/performance/): check `usePerformance().isLowPower` and drop animations and transitions when it is true. Use the theme tokens (`hsl(var(--chart-1))` and friends) rather than fixed colors. For a multi-series chart, build on `MultiSeriesChart` and `SeriesLegend` from `@checkstack/ui` (the built-in time series panel does) instead of a charting library.

## Test it

The example query is what the editor and the AI start from, so prove that it parses. Then render your visualization with frames you write by hand:

```tsx
import "@checkstack/test-utils-frontend/setup";
import { expect, it } from "bun:test";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import { fooDataSourceSpec } from "@acme/foo-common";
import { TopologyPanel } from "./TopologyPanel";
import fooPlugin from "./index";

it("accepts its own example query", () => {
  const { schema } = fooDataSourceSpec.query;
  expect(schema.safeParse(fooDataSourceSpec.ai.exampleQuery).success).toBe(true);
});

it("says so when there is no data", async () => {
  const view = await renderPlugin({
    plugin: fooPlugin,
    ui: <TopologyPanel frames={[]} options={{ columns: 2 }} width={400} height={300} timeRange={range} />,
  });
  await view.findByText("No data");
});
```

## AI agents

The chat assistant and MCP clients build dashboards with the same building blocks as the UI, through three pieces dashboards-backend owns:

- `dashboards.getBuildingBlocks` (read) returns the grid rules, every visualization with its options as JSON Schema, every registered data source with its query JSON Schema, example query and how to find its ids, and the widgets.
- `dashboards.propose` (mutate) takes a whole draft. Its dry run validates panel types, options, queries (required fields, unknown fields), widget ids, the 24-column grid and overlaps, and returns every problem at once; a valid draft comes back with a text picture of the layout for the confirm card. With `dashboardId` it edits that dashboard and returns a per-panel diff. `createDashboard` and `updateDashboard` declare it as their `handTool`, so agents always go through validation.
- `dashboards.inspect` (read) returns a text picture of a dashboard's layout, its `viewUrl`, a `signInUrl` and, for public dashboards, a `publicUrl`. The applied result of `dashboards.propose` carries the same links, so an agent with browser tools and vision can open the dashboard, screenshot it and fix what looks wrong. There is no server-side rendering.
- A "Building dashboards" guidance section with the discover, draft, propose, check chain and layout conventions.

Links are built from `BASE_URL`. `signInUrl` is `/auth/login?returnTo=<dashboard path>`: the user signs in in the agent's browser themselves and lands on the dashboard. The sign-in page only follows a same-origin path (`safeReturnPath`), so `returnTo` cannot be used as an open redirect. Agents are told never to ask for or type a password.

Register your data source spec and any widget from your backend's `init`:

```ts
import { dashboardBlockExtensionPoint } from "@checkstack/dashboards-backend-api";
import { defineDashboardWidgetSpec } from "@checkstack/dashboards-common";
import { fooDataSourceSpec } from "@acme/foo-common";
import { fooSnapshotReader } from "./dashboard-snapshot-readers";

init: async () => {
  const blocks = env.getExtensionPoint(dashboardBlockExtensionPoint);
  // A data source and its wall-screen snapshot reader register in ONE call.
  blocks.register({ kind: "dataSource", ...fooDataSourceSpec, snapshot: fooSnapshotReader });
  // A widget registers the same way (the snapshot reader is optional).
  // `defineDashboardWidgetSpec` qualifies the id: "foo.dashboard.queues".
  blocks.register({
    kind: "widget",
    ...defineDashboardWidgetSpec({
      plugin: pluginMetadata,
      id: "dashboard.queues",
      label: "Queues",
      description: "Backlog of every queue",
      defaultSize: { w: 24, h: 6 },
    }),
  });
}
```

The snapshot reader is typed with the data source's query (`DashboardSnapshotReader<FooQuery>`), so it must accept the spec's query type. The registry parses each stored panel query with the spec's `query` schema (defaults applied) before calling the reader, so the reader never sees an unparsed query.

`kind` names what the block is; the host never guesses it from a property. Block ids are checked against the PLUGIN THAT REGISTERS them: `foo` cannot register `healthcheck.status` even though the spec helper only takes the metadata you pass. A plugin that keeps ids from before it owned the namespace declares them with `aliasNamespaces: ["old"]` on the block.

Registration rejects a spec whose example query does not parse or leaves a required field empty, or that recommends an unknown visualization. Test your spec with `checkDataSourceSpec({ spec })` from `@checkstack/dashboards-common`. Write `howToFill` with `{{tool:...}}` placeholders; they are rendered to the tool names clients call.

## Ad-hoc query page

`/dashboards/explore` (`dashboardsRoutes.routes.explore`) previews one data-source query without a dashboard and saves it into a new dashboard through `CreateDashboardDialog` with `seedPanels`. Any surface can open it pre-filled with `buildExploreQueryHref` from `@checkstack/dashboards-common`; the page reads the seed back with `readExploreQueryParams`, and normalizes the query with the data source's own `normalizeQuery`, because the URL is untrusted input:

```ts
import { buildExploreQueryHref } from "@checkstack/dashboards-common";

const href = buildExploreQueryHref({
  dataSourceId: "metricstream.metric",
  query: { streamId, metricName: "http_requests_total", aggregation: "rate" },
  systemId, // optional: binds the query to a system
});
// /dashboards/explore?ds=metricstream.metric&q=<base64url JSON>&system=...
```

## Kiosk variant

`DashboardView` has four variants: `page`, `pinned`, `public` and `kiosk`. `pinned` is read-only and renders the grid only (the Home section draws the title and actions); it keeps its own time range from the dashboard's settings, so several pinned dashboards can share Home, and opening a panel goes to the dashboard's page. `DashboardPage` renders `kiosk` when `useKioskMode().active` (the view route declares `kiosk: true`): read-only, the title only, no toolbar, no edit or panel actions. The time range comes from the URL through the global scope.

## Contracts and access

The backend contract (`DashboardsApi`) exposes `listDashboards`, `listDashboardsForSystem`, `getDashboard`, `getPublishedDashboard`, `createDashboard`, `updateDashboard`, `deleteDashboard`, and the Home pin procedures `getHomePins`, `setMyHomePins`, `resetMyHomePins` and `setGlobalHomePins`. Access rules:

| Rule | Default | Grants |
|------|---------|--------|
| `dashboards.dashboard.read` | Yes | View dashboards shared with signed-in users or your roles |
| `dashboards.dashboard.manage` | No | Create, edit and delete any dashboard |
| `dashboards.home.manage` | No | Pin dashboards to Home for everyone (an admin setting, separate from building dashboards) |
| `dashboards.published.read` | Yes (also anonymous) | View public dashboards without signing in |

`createDashboard` is parent-gated on `catalog.system`: a team that manages the system may create a dashboard for it, and the chosen team becomes the owner. A global dashboard (no `systemId`) needs the global manage rule or a dashboards create grant. `updateDashboard` and `deleteDashboard` use `{ by: "id" }`, so a team grant on the dashboard is enough.

`getHomePins` resolves the caller's own list when they have one (an empty list included), else the default pins, else none (`resolveHomePins`), skipping any dashboard the caller cannot view. `setMyHomePins` and `setGlobalHomePins` take the complete ordered list (at most `HOME_MAX_PINS`, 20) and reject it, naming every id, when the caller cannot view one. `setGlobalHomePins` is deliberately global-only and needs `dashboards.home.manage`; pinning or resetting your own (`getHomePins`, `setMyHomePins`, `resetMyHomePins`) needs only a signed-in account (`userType: "user"`, no rule). `listDashboards` and `getDashboard` also answer team-grant-only callers (post-filtered to the dashboards their team may see). `getPublicAccessGaps` reports the data sources of a dashboard that a guest cannot use because the Anonymous role lacks a capability; the editor and the `propose` dry run show it as a warning. Every data source spec declares `requiredCapabilities` explicitly (no inference).

```ts
createDashboard: proc({
  // ...
  access: [dashboardsAccess.dashboard.manage],
  instanceAccess: {
    by: "create",
    teamIdParam: "teamId",
    idField: "id",
    parent: { type: catalogResourceTypes.system, idParam: "systemId" },
  },
}),
```

## Export format

`toDashboardExport` produces a portable document (`schemaVersion: 1`, title, description, tags, panels, settings) with no system or owner ids. `DashboardExportSchema` validates it on import.

## Starter templates

The dashboards plugin owns the starter templates ("Blank", "Service overview") but names no data source. Plugins contribute the panels of a template through `DashboardTemplatePanelsSlot`; a panel whose data source is not installed is dropped when a dashboard is created.

```ts
import { DashboardTemplatePanelsSlot } from "@checkstack/dashboards-common";

// in the frontend plugin's `extensions`
ext.metadata(DashboardTemplatePanelsSlot, {
  id: "dashboard.template.overview",
  metadata: { templateId: "overview", panels: [statusPanel, latencyPanel] },
});
```

The AI building-blocks tool builds its example panel from the first registered time series data source's own `ai.exampleQuery`, so it names no plugin either.
