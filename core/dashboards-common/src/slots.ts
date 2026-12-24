import { pluginMetadata } from "./plugin-metadata";
import React from "react";
import type {
  ResolvedTimeRange,
  TimeRange,
  Text,
  Versioned,
} from "@checkstack/common";
import {
  createSlot,
  type ExtensionReads,
  type ExtensionScope,
  type GatedRead,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import type { Panel } from "./schemas";
import type { DataFrame, DataFrameKind } from "./data-frames";
import {
  migrateStoredDocument,
  stampDocumentVersion,
  type StoredDocument,
} from "./versioned-document";
import type { DashboardDataSourceSpec } from "./building-blocks";

/** A query document as stored in a panel (opaque to the platform). */
export type QueryDocument = Record<string, unknown>;

/** Small icon component (lucide icons fit). */
export type DashboardIcon = React.ComponentType<{ className?: string }>;

// =============================================================================
// DATA SOURCES
// =============================================================================

/** Props of a data source's query editor (the slot component). */
export interface DataSourceQueryEditorProps {
  /** The system the dashboard belongs to - editors scope pickers to it. */
  systemId: string;
  query: QueryDocument;
  onChange: (query: QueryDocument) => void;
}

/** What a data source query is evaluated against. */
export interface DataSourceQueryContext {
  systemId: string;
  timeRange: ResolvedTimeRange;
  /** Upper bound on points per series the panel can usefully draw. */
  maxDataPoints: number;
}

/**
 * The result of a data source's query: a gate-fused read of its frames. A
 * panel renders `denied` as "no access", `error` as the error badge and only a
 * READY result as data (or "no data"), so a failed or refused read never shows
 * as an empty chart. Merge several reads with `mergeReads`.
 */
export type DataSourceQueryResult = GatedRead<DataFrame[]>;

export interface DataSourceUseQueryDataArgs<Q extends QueryDocument = QueryDocument> {
  query: Q;
  context: DataSourceQueryContext;
  /** False for hidden queries / panels outside the viewport. */
  enabled: boolean;
}

/**
 * Metadata of a contributed data source. Built by
 * {@link defineDashboardDataSource}; consumers only see the erased
 * (`QueryDocument`) shape.
 */
export interface DashboardDataSourceMetadata extends SlotOrdering {
  /** Qualified id, `${pluginId}.${id}` - stored in each panel query. */
  id: string;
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
  /**
   * React hook running the query. Called once per panel query component; the
   * platform remounts that component when the data source changes, so the hook
   * order is stable. MUST be authorized as the viewing user - use your plugin's
   * own `usePluginClient` queries, never a privileged path.
   */
  useQueryData: (args: DataSourceUseQueryDataArgs) => DataSourceQueryResult;
}

/**
 * Data sources plugins contribute to system dashboards. The slot COMPONENT is
 * the data source's query editor; the metadata carries the query runner.
 */
export const DashboardDataSourceSlot = createSlot<
  DataSourceQueryEditorProps,
  DashboardDataSourceMetadata
>({ plugin: pluginMetadata, id: "data-source" });

/** Typed props of a data source's own query editor. */
export interface TypedQueryEditorProps<Q extends QueryDocument> {
  systemId: string;
  query: Q;
  onChange: (query: Q) => void;
}

type EditorImpl<Q extends QueryDocument> =
  | { editor: React.ComponentType<TypedQueryEditorProps<Q>>; loadEditor?: never }
  | {
      loadEditor: () => Promise<{
        default: React.ComponentType<TypedQueryEditorProps<Q>>;
      }>;
      editor?: never;
    };

/**
 * Declare a dashboard data source. Put the result in your frontend plugin's
 * `extensions: [...]`. The `spec` (id, label, description, produced frames,
 * query schema, AI guide) lives in your `*-common` package - see
 * `defineDashboardDataSourceSpec` - so the backend can register the SAME spec
 * for AI agents.
 *
 * ```tsx
 * import { LineChart } from "lucide-react";
 * import { useMetricQueryData } from "./use-metric-query-data";
 *
 * // Pass `Q` explicitly: a zod schema with `.default()`s does not infer it.
 * defineDashboardDataSource<MetricQuery>({
 *   scope: ext,
 *   spec: metricDataSourceSpec, // from @checkstack/metricstream-common
 *   icon: LineChart,
 *   defaultQuery: () => MetricQuerySchema.parse({}),
 *   describeQuery: (q) => q.metricName,
 *   useQueryData: useMetricQueryData,
 *   loadEditor: () => import("./MetricQueryEditor").then((m) => ({ default: m.MetricQueryEditor })),
 * });
 * ```
 *
 * The stored query is parsed with the spec's `query` schema (apply
 * `.default()`s there) before it reaches your editor or hook, so both always
 * see a typed `Q`.
 */
export function defineDashboardDataSource<Q extends QueryDocument>(
  props: {
    /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
    scope: ExtensionScope;
    spec: DashboardDataSourceSpec<Q>;
    icon?: DashboardIcon;
    defaultQuery: (args: { systemId: string }) => Q;
    describeQuery: (query: Q) => string;
    useQueryData: (args: DataSourceUseQueryDataArgs<Q>) => DataSourceQueryResult;
    /**
     * The procedures `useQueryData` and the editor read. Declare them as
     * `optionalReads`: a data source stays registered for every caller (a
     * stored panel must still resolve its source), and a panel whose reads
     * are denied renders "No access" from its gated read.
     */
    optionalReads?: ExtensionReads["optionalReads"];
  } & EditorImpl<Q>,
) {
  const { spec, scope } = props;
  const input = { ...props, ...spec };
  const dataSourceId = spec.id;
  if (!dataSourceId.startsWith(`${scope.idPrefix}.`)) {
    throw new Error(
      `Dashboard data source "${dataSourceId}" must be qualified by the contributing plugin "${scope.idPrefix}".`,
    );
  }
  // The extension id is minted by the scope: `<pluginId>.<local>.dataSource`.
  const id = `${dataSourceId.slice(scope.idPrefix.length + 1)}.dataSource`;
  // Stored query documents are referentially stable (they live in panel
  // state), so caching the parse per document gives hooks + editors a stable
  // typed query across renders (safe to use in memo/query keys).
  const parsed = new WeakMap<QueryDocument, Q>();
  const parse = (raw: QueryDocument): Q => {
    const cached = parsed.get(raw);
    if (cached) return cached;
    const result = spec.query.safeValidate(
      migrateStoredDocument({ document: raw, versioned: spec.query }),
    );
    const value = result.success ? result.data : input.defaultQuery({ systemId: "" });
    parsed.set(raw, value);
    return value;
  };
  const wrapEditor = (
    Editor: React.ComponentType<TypedQueryEditorProps<Q>>,
  ): React.ComponentType<DataSourceQueryEditorProps> => {
    const Wrapped = (props: DataSourceQueryEditorProps) =>
      React.createElement(Editor, {
        systemId: props.systemId,
        query: parse(props.query),
        // Every write carries the version it was written at (`$v`).
        onChange: (q: Q) =>
          props.onChange(
            stampDocumentVersion({ document: q, version: spec.query.version }),
          ),
      });
    Wrapped.displayName = `DataSourceEditor(${dataSourceId})`;
    return Wrapped;
  };
  const { useQueryData } = input;
  const metadata: DashboardDataSourceMetadata = {
    id: dataSourceId,
    label: input.label,
    description: input.description,
    icon: input.icon,
    produces: input.produces,
    defaultQuery: (args) =>
      stampDocumentVersion({
        document: input.defaultQuery(args),
        version: spec.query.version,
      }),
    normalizeQuery: (query) => parse(query),
    describeQuery: (query) => input.describeQuery(parse(query)),
    useQueryData: (args) =>
      useQueryData({ ...args, query: parse(args.query) }),
  };
  if (input.editor) {
    return scope.slot(DashboardDataSourceSlot, {
      id,
      metadata,
      optionalReads: input.optionalReads,
      component: wrapEditor(input.editor),
    });
  }
  const load = input.loadEditor;
  return scope.slot(DashboardDataSourceSlot, {
    id,
    metadata,
    optionalReads: input.optionalReads,
    load: () => load().then((m) => ({ default: wrapEditor(m.default) })),
  });
}

// =============================================================================
// VISUALIZATIONS
// =============================================================================

/** Props every visualization (panel renderer) receives. */
export interface VisualizationProps {
  frames: DataFrame[];
  options: Record<string, unknown>;
  /** Content box of the panel in px (excludes the header). */
  width: number;
  height: number;
  timeRange: ResolvedTimeRange;
  /** Set when the panel may change the dashboard time range (drag-to-zoom). */
  onTimeRangeChange?: (range: TimeRange) => void;
  /**
   * The panel's title and description, for visualizations that draw their own
   * (e.g. a chromeless section header). Card panels show them in the header.
   */
  title?: string;
  description?: string;
}

/** What {@link DashboardVisualizationMetadata.contentHeight} may look at. */
export type VisualizationContentProps = Pick<
  VisualizationProps,
  "frames" | "options" | "width"
>;

export interface VisualizationOptionsEditorProps {
  options: Record<string, unknown>;
  onChange: (options: Record<string, unknown>) => void;
}

export interface DashboardVisualizationMetadata extends SlotOrdering {
  /** Qualified id, `${pluginId}.${id}` - stored as the panel `type`. */
  id: string;
  label: Text;
  description: Text;
  icon?: DashboardIcon;
  /** False for static panels (text) - hides the query editor. */
  acceptsQueries: boolean;
  /** Frame kinds this visualization renders well (used for suggestions). */
  accepts: DataFrameKind[];
  /**
   * The stored `panel.options` document: schema (every field is defaulted),
   * version (stored as `$v`) and SYNCHRONOUS migrations.
   */
  options: Versioned<StoredDocument>;
  /** Options a new panel starts with (typed from `options`). */
  defaultOptions: Record<string, unknown>;
  /** Default grid size for a new panel. */
  defaultSize: { w: number; h: number };
  /** Smallest grid size it stays readable at (default 2 x 2). */
  minSize?: { w: number; h: number };
  /**
   * `card` (default) wraps the panel in a bordered card with a title header.
   * `none` renders the visualization straight onto the dashboard - for layout
   * elements like section headers and dividers, which draw their own title.
   */
  chrome?: "card" | "none";
  /**
   * How tall the content is, so a panel does not stay half empty:
   *
   * - omitted: the visualization fills the height it gets (a chart). The panel
   *   keeps its height everywhere.
   * - `"auto"`: a list, a table or a text with a natural height. The panel takes
   *   it when panels stand in one column (a phone), up to a maximum. The
   *   component must be able to shrink and scroll (`min-h-0`, `overflow-auto`).
   * - a function: the height in px a drawing of fixed proportions (a number, a
   *   gauge) needs at `width`. Used when panels stand in one column.
   */
  contentHeight?: "auto" | ((props: VisualizationContentProps) => number);
  /**
   * For a visualization whose panel title IS its content (a section header):
   * the title a new panel starts with. Adding one opens its editor so it can
   * be named; without it a new layout panel just drops in untitled.
   */
  newPanelTitle?: Text;
  OptionsEditor?: React.ComponentType<VisualizationOptionsEditorProps>;
}

/**
 * Contribute a panel visualization to dashboards. The slot COMPONENT renders the panel body; built-ins
 * (time series, stat, gauge, bar gauge, table, logs, status, text) are
 * registered by the dashboards frontend itself through this same slot.
 */
export const DashboardVisualizationSlot = createSlot<
  VisualizationProps,
  DashboardVisualizationMetadata
>({ plugin: pluginMetadata, id: "visualization" });

/**
 * Declare a dashboard visualization; see {@link DashboardVisualizationSlot}.
 * `defaultOptions` is typed from `options` (its input: defaulted fields
 * may be omitted). Built-ins take both from their shared spec in
 * `BUILTIN_VISUALIZATION_SPECS`, where `defineVisualizationSpec` checks them.
 */
export function defineDashboardVisualization<
  T extends StoredDocument,
  TIn extends StoredDocument,
>(
  input: {
    /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
    scope: ExtensionScope;
    /** Local id; qualified to `<pluginId>.<id>` by the scope. */
    id: string;
    /** The stored `panel.options`; `defaultOptions` is typed from its schema. */
    options: Versioned<T, TIn>;
    defaultOptions: NoInfer<TIn>;
  } & Omit<
    DashboardVisualizationMetadata,
    "id" | "options" | "defaultOptions"
  > &
    (
      | { component: React.ComponentType<VisualizationProps>; load?: never }
      | {
          load: () => Promise<{
            default: React.ComponentType<VisualizationProps>;
          }>;
          component?: never;
        }
    ),
) {
  const { scope, id, component, load, ...rest } = input;
  const visualizationId = scope.fullId(id);
  const metadata: DashboardVisualizationMetadata = {
    ...rest,
    id: visualizationId,
  };
  const extId = `${id}.visualization`;
  if (component) {
    return scope.slot(DashboardVisualizationSlot, {
      id: extId,
      metadata,
      component,
    });
  }
  if (!load) throw new Error(`Visualization ${visualizationId} needs a component or load`);
  return scope.slot(DashboardVisualizationSlot, {
    id: extId,
    metadata,
    load,
  });
}

/**
 * A panel's stored visualization options brought to the visualization's
 * current version (its `$v` migrated forward, key removed). Feed the result to
 * the visualization component.
 */
export function currentVisualizationOptions({
  metadata,
  options,
}: {
  metadata: Pick<DashboardVisualizationMetadata, "options">;
  options: Record<string, unknown>;
}): Record<string, unknown> {
  return migrateStoredDocument({
    document: options,
    versioned: metadata.options,
  });
}

// =============================================================================
// STARTER TEMPLATES
// =============================================================================

/**
 * Starter panels a plugin adds to one of the dashboards-owned templates (the
 * "overview" template). Metadata only: nothing is rendered. A panel whose data
 * source is not installed is dropped when a dashboard is created from the
 * template, so the template degrades gracefully when a plugin is missing. The
 * dashboards plugin names no contributor's data source id.
 *
 * @example
 * ext.metadata(DashboardTemplatePanelsSlot, {
 *   id: "dashboard.template.overview",
 *   metadata: {
 *     templateId: "overview",
 *     panels: [
 *       PanelSchema.parse({
 *         id: "status",
 *         type: "dashboards.timeseries",
 *         title: "Status",
 *         gridPos: { x: 0, y: 0, w: 6, h: 4 },
 *       }),
 *     ],
 *   },
 * });
 */
export interface DashboardTemplatePanelsMetadata extends SlotOrdering {
  /** The template the panels join (`overview`). */
  templateId: string;
  /** Panels with a valid grid position; the layout compacts on first render. */
  panels: Panel[];
}

/**
 * Contribute metadata-only panels to a dashboard template (such as the
 * "overview" template), so each plugin adds the panels for its own data sources.
 */
export const DashboardTemplatePanelsSlot = createSlot<
  undefined,
  DashboardTemplatePanelsMetadata
>({ plugin: pluginMetadata, id: "template-panels" });
