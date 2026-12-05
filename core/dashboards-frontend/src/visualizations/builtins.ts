import React from "react";
import {
  Activity,
  BarChart3,
  Gauge,
  Hash,
  Heading,
  LineChart,
  Minus,
  ScrollText,
  Table2,
  Type,
} from "lucide-react";
import {
  BUILTIN_VISUALIZATION_SPECS,
  defineDashboardVisualization,
  pluginMetadata,
  type DashboardVisualizationSpec,
  type VisualizationOptionsEditorProps,
} from "@checkstack/dashboards-common";

/**
 * Built-in visualizations, contributed through the SAME slot third-party
 * plugins use. Renderers and option editors are lazy so the charting code only
 * loads on dashboard pages. Option editors render inside the panel editor's
 * Suspense boundary.
 */

type EditorModule = typeof import("./option-editors");

function lazyEditor(
  pick: (
    m: EditorModule,
  ) => React.ComponentType<VisualizationOptionsEditorProps>,
): React.ComponentType<VisualizationOptionsEditorProps> {
  return React.lazy(() =>
    import("./option-editors").then((m) => ({ default: pick(m) })),
  );
}

/** The renderer-facing fields of a shared visualization spec. */
function vizMeta({
  id,
  label,
  description,
  acceptsQueries,
  accepts,
  defaultSize,
  minSize,
  chrome,
}: DashboardVisualizationSpec) {
  return { id, label, description, acceptsQueries, accepts, defaultSize, minSize, chrome };
}

export const BUILTIN_VISUALIZATION_IDS = {
  timeseries: "dashboards.timeseries",
  stat: "dashboards.stat",
  gauge: "dashboards.gauge",
  bargauge: "dashboards.bargauge",
  table: "dashboards.table",
  logs: "dashboards.logs",
  status: "dashboards.status",
  text: "dashboards.text",
  section: "dashboards.section",
  divider: "dashboards.divider",
} as const;

export const builtinVisualizations = [
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.timeseries),
    icon: LineChart,
    defaultOptions: {},
    order: 0,
    OptionsEditor: lazyEditor((m) => m.TimeSeriesOptionsEditor),
    load: () =>
      import("./TimeSeriesViz").then((m) => ({ default: m.TimeSeriesViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.stat),
    icon: Hash,
    defaultOptions: {},
    order: 1,
    OptionsEditor: lazyEditor((m) => m.StatOptionsEditor),
    load: () => import("./StatViz").then((m) => ({ default: m.StatViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.gauge),
    icon: Gauge,
    defaultOptions: {},
    order: 2,
    OptionsEditor: lazyEditor((m) => m.GaugeOptionsEditor),
    load: () => import("./GaugeViz").then((m) => ({ default: m.GaugeViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.bargauge),
    icon: BarChart3,
    defaultOptions: {},
    order: 3,
    OptionsEditor: lazyEditor((m) => m.BarGaugeOptionsEditor),
    load: () =>
      import("./BarGaugeViz").then((m) => ({ default: m.BarGaugeViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.status),
    icon: Activity,
    defaultOptions: {},
    order: 4,
    OptionsEditor: lazyEditor((m) => m.StatusOptionsEditor),
    load: () => import("./StatusViz").then((m) => ({ default: m.StatusViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.table),
    icon: Table2,
    defaultOptions: {},
    order: 5,
    OptionsEditor: lazyEditor((m) => m.TableOptionsEditor),
    load: () => import("./TableViz").then((m) => ({ default: m.TableViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.logs),
    icon: ScrollText,
    defaultOptions: {},
    order: 6,
    OptionsEditor: lazyEditor((m) => m.LogsOptionsEditor),
    load: () => import("./LogsViz").then((m) => ({ default: m.LogsViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.text),
    icon: Type,
    defaultOptions: {
      markdown: "## Notes\n\nDescribe what this dashboard is for.",
    },
    order: 7,
    OptionsEditor: lazyEditor((m) => m.TextOptionsEditor),
    load: () => import("./TextViz").then((m) => ({ default: m.TextViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.section),
    icon: Heading,
    defaultOptions: {},
    order: 8,
    OptionsEditor: lazyEditor((m) => m.SectionOptionsEditor),
    load: () => import("./LayoutViz").then((m) => ({ default: m.SectionViz })),
  }),
  defineDashboardVisualization({
    pluginMetadata,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.divider),
    icon: Minus,
    defaultOptions: {},
    order: 9,
    OptionsEditor: lazyEditor((m) => m.DividerOptionsEditor),
    load: () => import("./LayoutViz").then((m) => ({ default: m.DividerViz })),
  }),
];

/** Pick the best visualization for the frame kinds a data source produces. */
export function suggestVisualization({
  produces,
}: {
  produces: ReadonlyArray<"timeseries" | "table" | "logs">;
}): string {
  if (produces[0] === "logs") return BUILTIN_VISUALIZATION_IDS.logs;
  if (produces[0] === "table") {
    return BUILTIN_VISUALIZATION_IDS.table;
  }
  return BUILTIN_VISUALIZATION_IDS.timeseries;
}
