import type { z } from "zod";
import type { MigrationChain, PluginMetadata, Text } from "@checkstack/common";
import {
  assertDocumentVersioning,
  type StoredDocument,
} from "./versioned-document";
import type { DataFrameKind } from "./data-frames";
import {
  BarGaugeOptionsSchema,
  DividerOptionsSchema,
  GaugeOptionsSchema,
  LogsOptionsSchema,
  SectionOptionsSchema,
  StatOptionsSchema,
  StatusOptionsSchema,
  TableOptionsSchema,
  TextOptionsSchema,
  TimeSeriesOptionsSchema,
} from "./visualization-options";

/**
 * The **building blocks** of a dashboard, described as plain data so both the
 * frontend (which renders them) and the backend (which describes them to AI
 * agents and validates AI-drafted dashboards) read ONE definition.
 *
 * - A **data source spec** lives in the owning plugin's `*-common` package. The
 *   frontend hands it to `defineDashboardDataSource`; the backend registers it
 *   with `dashboardBuildingBlocksExtensionPoint` (dashboards-backend).
 * - The **built-in visualizations** are described below.
 * - A **widget spec** describes a `DashboardSlot` section that can be placed on
 *   a dashboard; the owning backend registers it.
 */

/** A query document: the opaque per-data-source config stored on a panel. */
export type DataSourceQuery = Record<string, unknown>;

/**
 * Guidance for AI agents building dashboards with a data source. Refer to
 * tools with `{{tool:<plugin>.<name>}}` placeholders; they are rendered to the
 * provider-safe tool names when served.
 */
export interface DataSourceAiGuide<Q extends DataSourceQuery = DataSourceQuery> {
  /** When to pick this data source (one or two sentences). */
  useFor: string;
  /** How to fill each query field, naming the tools that discover the ids. */
  howToFill: string;
  /**
   * A complete, valid example query (ids are placeholders), typed as the data
   * source's own query type so a field it does not have does not compile.
   */
  exampleQuery: Q;
  /** Visualization ids that render this data source well, best first. */
  visualizations: string[];
}

/** The shared, framework-agnostic description of a dashboard data source. */
export interface DashboardDataSourceSpec<
  Q extends DataSourceQuery = DataSourceQuery,
> {
  /** Qualified id, `${pluginId}.${id}` - stored in each panel query. */
  dataSourceId: string;
  label: Text;
  description: Text;
  /** Frame kinds this data source can emit (used to suggest visualizations). */
  produces: DataFrameKind[];
  /** Parses the CURRENT shape of a stored query; every field should be defaulted. */
  querySchema: z.ZodType<Q>;
  /**
   * The current schema version of the stored query document (default 1).
   * Stored queries carry the version they were written at (`$v`, see
   * `migrateStoredDocument`); bump it together with a step in
   * `queryMigrations` whenever `querySchema` changes shape, so saved panels
   * keep working.
   */
  queryVersion: number;
  /** Typed v1 -> `queryVersion` chain (synchronous steps); required above 1. */
  queryMigrations?: MigrationChain<StoredDocument>;
  /** Group in the data source picker. */
  category?: Text;
  /** Link to the data source's documentation. */
  docsUrl?: string;
  /** Product version that introduced it. */
  since?: string;
  /** Fields that must be non-empty for the query to return data. */
  requiredFields: Array<keyof Q & string>;
  ai: DataSourceAiGuide<Q>;
  /**
   * Ids of the capabilities (`<pluginId>.<key>`) a viewer needs for this data
   * source to return data, e.g. `["healthcheck.viewHistory"]`. Panels are
   * queried through the owning plugin's API as the viewing user, so a public
   * dashboard's panel is empty for a guest unless the Anonymous role holds
   * these. Required: use the owning plugin's `*Capabilities` exports for the
   * ids, and `[]` only for a source that needs nothing.
   */
  requiredCapabilities: readonly string[];
}

/**
 * Declare a data source spec in your plugin's `*-common` package:
 *
 * ```ts
 * export const metricDataSourceSpec = defineDashboardDataSourceSpec<MetricQuery>({
 *   pluginMetadata,
 *   id: "metric", // -> "metricstream.metric"
 *   label: "Metrics",
 *   description: "Time series from a metric stream",
 *   produces: ["timeseries"],
 *   querySchema: MetricQuerySchema,
 *   requiredFields: ["streamId", "metricName"],
 *   ai: { useFor: "...", howToFill: "...", exampleQuery: {...}, visualizations: [...] },
 * });
 * ```
 */
export function defineDashboardDataSourceSpec<Q extends DataSourceQuery>({
  pluginMetadata,
  id,
  queryVersion = 1,
  ...rest
}: {
  /**
   * The contributing plugin's metadata (from its own `*-common`). The id is
   * qualified with it, and the dashboards host re-verifies the prefix against
   * the plugin that actually registers the block, so passing another plugin's
   * metadata fails at registration.
   */
  pluginMetadata: Pick<PluginMetadata, "pluginId">;
  id: string;
  queryVersion?: number;
  /** The AI guide; `exampleQuery` is checked against `querySchema`'s type. */
  ai: DataSourceAiGuide<NoInfer<Q>>;
} & Omit<
  DashboardDataSourceSpec<Q>,
  "dataSourceId" | "ai" | "queryVersion"
>): DashboardDataSourceSpec<Q> {
  const dataSourceId = `${pluginMetadata.pluginId}.${id}`;
  assertDocumentVersioning({
    versioning: { version: queryVersion, migrations: rest.queryMigrations },
    what: `Dashboard data source ${dataSourceId} query`,
  });
  return { ...rest, queryVersion, dataSourceId };
}

/** The shared description of a dashboard widget (a `DashboardSlot` section). */
export interface DashboardWidgetSpec {
  /** Qualified `DashboardSlot` extension id, e.g. `dashboard.system-health`. */
  widgetId: string;
  title: Text;
  description: Text;
  /** Grid size a new widget panel gets. */
  defaultSize: { w: number; h: number };
  /** Group in the widget picker. */
  category?: Text;
  /** Link to the widget's documentation. */
  docsUrl?: string;
  /** Product version that introduced it. */
  since?: string;
}

/**
 * Declare a widget spec in your plugin's `*-common` package. The id is
 * qualified with the plugin id (`id: "dashboard.cards"` in plugin
 * `announcement` -> `announcement.dashboard.cards`, the `DashboardSlot`
 * extension id your frontend registers). The host verifies the prefix against
 * the plugin that registers the block.
 */
export function defineDashboardWidgetSpec({
  pluginMetadata,
  id,
  ...rest
}: {
  pluginMetadata: Pick<PluginMetadata, "pluginId">;
  id: string;
} & Omit<DashboardWidgetSpec, "widgetId">): DashboardWidgetSpec {
  return { ...rest, widgetId: `${pluginMetadata.pluginId}.${id}` };
}

// =============================================================================
// BUILT-IN VISUALIZATIONS
// =============================================================================

/** A visualization options schema: parses `panel.options` into a record. */
export type VisualizationOptionsSchema = z.ZodType<
  Record<string, unknown>,
  Record<string, unknown>
>;

/** The shared description of a visualization (panel type). */
export interface DashboardVisualizationSpec {
  /** Short id within the dashboards plugin, e.g. `timeseries`. */
  id: string;
  /** Qualified id stored as the panel `type`, e.g. `dashboards.timeseries`. */
  visualizationId: string;
  label: Text;
  description: Text;
  /** False for static panels (text, section, divider): no queries. */
  acceptsQueries: boolean;
  /** Frame kinds it renders well. */
  accepts: DataFrameKind[];
  defaultSize: { w: number; h: number };
  minSize?: { w: number; h: number };
  /** `none` = drawn straight onto the dashboard (layout elements). */
  chrome?: "card" | "none";
  /** Validates the CURRENT shape of `panel.options`; every field is defaulted. */
  optionsSchema: VisualizationOptionsSchema;
  /**
   * The current schema version of `panel.options` (default 1); stored options
   * carry the version they were written at (`$v`). Bump it with a step in
   * `optionsMigrations` whenever `optionsSchema` changes shape.
   */
  optionsVersion: number;
  /** Typed v1 -> `optionsVersion` chain (synchronous steps); required above 1. */
  optionsMigrations?: MigrationChain<StoredDocument>;
  /**
   * Options a new panel starts with (the frontend seeds the panel with them;
   * omitted fields take the schema defaults). Typed from `optionsSchema` by
   * {@link defineVisualizationSpec}.
   */
  defaultOptions: Record<string, unknown>;
  /** For AI agents: when to use it. */
  useFor: string;
}


/**
 * Declare a visualization spec. `defaultOptions` is typed as the INPUT of
 * `optionsSchema` (fields with a schema default may be omitted), so a default
 * naming an option the schema does not have, or of the wrong type, does not
 * compile. Returns the erased spec both sides read.
 */
export function defineVisualizationSpec<S extends VisualizationOptionsSchema>(
  spec: Omit<
    DashboardVisualizationSpec,
    "visualizationId" | "optionsSchema" | "defaultOptions" | "optionsVersion"
  > & {
    /** Qualified id stored as the panel `type`. */
    visualizationId: string;
    optionsSchema: S;
    optionsVersion?: number;
    defaultOptions: z.input<NoInfer<S>>;
  },
): DashboardVisualizationSpec {
  const optionsVersion = spec.optionsVersion ?? 1;
  assertDocumentVersioning({
    versioning: { version: optionsVersion, migrations: spec.optionsMigrations },
    what: `Dashboard visualization ${spec.visualizationId} options`,
  });
  return { ...spec, optionsVersion };
}

function builtinViz<S extends VisualizationOptionsSchema>(
  spec: Omit<
    DashboardVisualizationSpec,
    "visualizationId" | "optionsSchema" | "defaultOptions" | "optionsVersion"
  > & {
    optionsSchema: S;
    defaultOptions: z.input<NoInfer<S>>;
  },
): DashboardVisualizationSpec {
  return defineVisualizationSpec<S>({
    ...spec,
    visualizationId: `dashboards.${spec.id}`,
  });
}

/**
 * The built-in visualizations. The frontend registers its renderers from these
 * entries; the backend describes and validates against them.
 */
export const BUILTIN_VISUALIZATION_SPECS = {
  timeseries: builtinViz({
    id: "timeseries",
    label: "Time series",
    description: "Lines, areas or bars over time, with legend and drag-to-zoom",
    acceptsQueries: true,
    accepts: ["timeseries"],
    defaultSize: { w: 12, h: 8 },
    optionsSchema: TimeSeriesOptionsSchema,
    defaultOptions: {},
    useFor:
      "Trends over the dashboard time range: latency, throughput, error counts. Use style 'bars' for counts (runs, failures, log volume), 'line' or 'area' for measurements.",
  }),
  stat: builtinViz({
    id: "stat",
    label: "Stat",
    description: "One big number per series, coloured by status thresholds (up / degraded / down)",
    acceptsQueries: true,
    accepts: ["timeseries"],
    defaultSize: { w: 6, h: 5 },
    optionsSchema: StatOptionsSchema,
    defaultOptions: {},
    useFor:
      "A headline number (current latency, success rate, error count). Put 3-4 side by side at the top of a dashboard.",
  }),
  gauge: builtinViz({
    id: "gauge",
    label: "Gauge",
    description: "Radial gauge against a min/max with status threshold bands",
    acceptsQueries: true,
    accepts: ["timeseries"],
    defaultSize: { w: 6, h: 7 },
    optionsSchema: GaugeOptionsSchema,
    defaultOptions: {},
    useFor: "A bounded value against a known range, e.g. a percentage 0-100.",
  }),
  bargauge: builtinViz({
    id: "bargauge",
    label: "Bar gauge",
    description: "Horizontal segmented bars comparing series side by side",
    acceptsQueries: true,
    accepts: ["timeseries"],
    defaultSize: { w: 8, h: 7 },
    optionsSchema: BarGaugeOptionsSchema,
    defaultOptions: {},
    useFor: "Comparing one value across many series (per check, per label).",
  }),
  status: builtinViz({
    id: "status",
    label: "Status",
    description: "Health tiles for anything with a status column",
    acceptsQueries: true,
    accepts: ["table"],
    defaultSize: { w: 8, h: 6 },
    optionsSchema: StatusOptionsSchema,
    defaultOptions: {},
    useFor: "Current health of checks or SLOs as status tiles (glyph + word).",
  }),
  table: builtinViz({
    id: "table",
    label: "Table",
    description: "Sortable rows; series are reduced to one value each",
    acceptsQueries: true,
    accepts: ["table", "timeseries"],
    defaultSize: { w: 12, h: 8 },
    optionsSchema: TableOptionsSchema,
    defaultOptions: {},
    useFor: "Lists (traces, SLO objectives) or many series reduced to one value each.",
  }),
  logs: builtinViz({
    id: "logs",
    label: "Logs",
    description: "Log lines with severity, expandable attributes",
    acceptsQueries: true,
    accepts: ["logs"],
    defaultSize: { w: 24, h: 10 },
    optionsSchema: LogsOptionsSchema,
    defaultOptions: {},
    useFor: "Raw log lines (a logs query in 'events' mode). Give it full width.",
  }),
  text: builtinViz({
    id: "text",
    label: "Text",
    description: "Markdown notes, runbook links and section headers",
    acceptsQueries: false,
    accepts: [],
    defaultSize: { w: 8, h: 4 },
    optionsSchema: TextOptionsSchema,
    defaultOptions: {
      markdown: "## Notes\n\nDescribe what this dashboard is for.",
    },
    useFor: "Context for readers: what the dashboard is for, runbook links, owners.",
  }),
  section: builtinViz({
    id: "section",
    label: "Section header",
    description: "A heading (the panel title) that labels the row below",
    acceptsQueries: false,
    accepts: [],
    defaultSize: { w: 24, h: 2 },
    minSize: { w: 3, h: 1 },
    chrome: "none",
    optionsSchema: SectionOptionsSchema,
    defaultOptions: {},
    useFor:
      "Label a group of panels (e.g. 'Latency', 'Errors'). The panel title is the heading text.",
  }),
  divider: builtinViz({
    id: "divider",
    label: "Divider",
    description: "A horizontal line, optionally labelled, between groups",
    acceptsQueries: false,
    accepts: [],
    defaultSize: { w: 24, h: 1 },
    minSize: { w: 2, h: 1 },
    chrome: "none",
    optionsSchema: DividerOptionsSchema,
    defaultOptions: {},
    useFor: "A quiet separator between groups when a heading would be too loud.",
  }),
};

/**
 * Problems with a data source spec's AI guide: an example query that does not
 * parse or leaves a required field empty, or a recommended visualization that
 * does not exist. Empty when the spec is consistent; the backend registry
 * rejects an inconsistent spec, and each owning plugin tests its specs with it.
 */
export function checkDataSourceSpec<Q extends DataSourceQuery>({
  spec,
}: {
  spec: DashboardDataSourceSpec<Q>;
}): string[] {
  const problems: string[] = [];
  // Typed as required, but registrations cross package boundaries as data: a
  // spec built from a stale copy must not silently skip the guest-access check.
  if (!Array.isArray(spec.requiredCapabilities)) {
    problems.push(
      "requiredCapabilities is missing: declare the capability ids the viewer needs (use [] only for a source that needs nothing)",
    );
  }
  const parsed = spec.querySchema.safeParse(spec.ai.exampleQuery);
  if (parsed.success) {
    for (const field of spec.requiredFields) {
      const value = parsed.data[field];
      if (value === undefined || value === null || value === "") {
        problems.push(`exampleQuery leaves required field "${field}" empty`);
      }
    }
  } else {
    problems.push(`exampleQuery does not parse: ${parsed.error.message}`);
  }
  const known = new Set(
    Object.values(BUILTIN_VISUALIZATION_SPECS).map((v) => v.visualizationId),
  );
  for (const viz of spec.ai.visualizations) {
    if (!known.has(viz)) problems.push(`unknown visualization "${viz}"`);
  }
  if (spec.ai.visualizations.length === 0) {
    problems.push("recommend at least one visualization");
  }
  return problems;
}
