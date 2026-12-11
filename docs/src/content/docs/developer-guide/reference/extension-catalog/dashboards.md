---
title: "Extension catalog: dashboards"
description: "Slots and extension points defined by the dashboards plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/dashboards-backend`, `@checkstack/dashboards-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `dashboards.dataSource`

Data sources plugins contribute to system dashboards. The slot COMPONENT is the data source's query editor; the metadata carries the query runner.

- Export: `DashboardDataSourceSlot` from `@checkstack/dashboards-common`
- Defined in: `core/dashboards-common/src/slots.ts`
- Context: `DataSourceQueryEditorProps`
- Metadata: `DashboardDataSourceMetadata`

Context (`DataSourceQueryEditorProps`):

```ts
/** The system the dashboard belongs to - editors scope pickers to it. */
systemId: string;
query: QueryDocument;
onChange: (query: QueryDocument) => void;
```

Metadata (`DashboardDataSourceMetadata`):

```ts
/** Qualified id, `${pluginId}.${id}` - stored in each panel query. */
dataSourceId: string;
label: Text;
description: Text;
icon?: DashboardIcon;
/** Frame kinds this data source can emit (used to suggest visualizations). */
produces: DataFrameKind[];
/** A fresh query for a new panel on `systemId`. */
defaultQuery: (args: { systemId: string }) => QueryDocument;
/** Apply defaults to a stored (possibly older / partial) query. */
normalizeQuery: (query: QueryDocument) => QueryDocument;
/** One-line summary for collapsed query rows. */
describeQuery: (query: QueryDocument) => string;
/** React hook running the query. Called once per panel query component; the platform remounts that component when the data source changes, so the hook order is stable. MUST be authorized as the viewing user - use your plugin's own `usePluginClient` queries, never a privileged path. */
useQueryData: (args: DataSourceUseQueryDataArgs) => DataSourceQueryResult;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { DashboardDataSourceSlot } from "@checkstack/dashboards-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(DashboardDataSourceSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: DataSourceQueryEditorProps
  metadata: { /* DashboardDataSourceMetadata */ },
});
```

### `dashboards.visualization`

Contribute a panel visualization to dashboards. The slot COMPONENT renders the panel body; built-ins (time series, stat, gauge, bar gauge, table, logs, status, text) are registered by the dashboards frontend itself through this same slot.

- Export: `DashboardVisualizationSlot` from `@checkstack/dashboards-common`
- Defined in: `core/dashboards-common/src/slots.ts`
- Context: `VisualizationProps`
- Metadata: `DashboardVisualizationMetadata`

Context (`VisualizationProps`):

```ts
frames: DataFrame[];
options: Record<string, unknown>;
/** Content box of the panel in px (excludes the header). */
width: number;
height: number;
timeRange: ResolvedTimeRange;
/** Set when the panel may change the dashboard time range (drag-to-zoom). */
onTimeRangeChange?: (range: TimeRange) => void;
/** The panel's title and description, for visualizations that draw their own (e.g. a chromeless section header). Card panels show them in the header. */
title?: string;
description?: string;
```

Metadata (`DashboardVisualizationMetadata`):

```ts
/** Qualified id, `${pluginId}.${id}` - stored as the panel `type`. */
visualizationId: string;
label: Text;
description: Text;
icon?: DashboardIcon;
/** False for static panels (text) - hides the query editor. */
acceptsQueries: boolean;
/** Frame kinds this visualization renders well (used for suggestions). */
accepts: DataFrameKind[];
/** Validates `panel.options`; every field is defaulted. */
optionsSchema: VisualizationOptionsSchema;
/** Options a new panel starts with (typed from `optionsSchema`). */
defaultOptions: Record<string, unknown>;
/** Default grid size for a new panel. */
defaultSize: { w: number; h: number };
/** Smallest grid size it stays readable at (default 2 x 2). */
minSize?: { w: number; h: number };
/** `card` (default) wraps the panel in a bordered card with a title header. `none` renders the visualization straight onto the dashboard - for layout elements like section headers and dividers, which draw their own title. */
chrome?: "card" | "none";
/** For a visualization whose panel title IS its content (a section header): the title a new panel starts with. Adding one opens its editor so it can be named; without it a new layout panel just drops in untitled. */
newPanelTitle?: string;
OptionsEditor?: React.ComponentType<VisualizationOptionsEditorProps>;
/** Sort position in the picker (lower first). */
order?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { DashboardVisualizationSlot } from "@checkstack/dashboards-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(DashboardVisualizationSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: VisualizationProps
  metadata: { /* DashboardVisualizationMetadata */ },
});
```

## Backend extension points

### `dashboards.block`

Register a dashboard building block (a data source or widget) so AI agents can discover it and drafted dashboards are validated.

- Export: `dashboardBlockExtensionPoint` from `@checkstack/dashboards-backend`
- Defined in: `core/dashboards-backend/src/building-blocks.ts`
- Interface: `DashboardBlockExtensionPoint`

Interface (`DashboardBlockExtensionPoint`):

```ts
register<Q extends DataSourceQuery>(block: DashboardDataSourceBlock<Q> | DashboardWidgetBlock): void;
```

Usage:

```ts
import { dashboardBlockExtensionPoint } from "@checkstack/dashboards-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(dashboardBlockExtensionPoint).register(/* block: DashboardDataSourceBlock<Q> | DashboardWidgetBlock */);
```
