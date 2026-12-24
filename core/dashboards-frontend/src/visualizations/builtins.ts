import React from "react";
import { extensionScope } from "@checkstack/frontend-api";
import {
  Activity,
  BarChart3,
  Gauge,
  Hash,
  LetterH,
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

import {
  barGaugeContentHeight,
  gaugeContentHeight,
  statContentHeight,
} from "../lib/content-height";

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
  options,
  defaultOptions,
}: DashboardVisualizationSpec) {
  return {
    // The scope qualifies the id again, so it takes the local part.
    id: id.slice(pluginMetadata.pluginId.length + 1),
    label,
    description,
    acceptsQueries,
    accepts,
    defaultSize,
    minSize,
    chrome,
    options,
    defaultOptions,
  };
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

const scope = extensionScope({ plugin: pluginMetadata });

export const builtinVisualizations = [
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.timeseries),
    icon: LineChart,
    order: 0,
    OptionsEditor: lazyEditor((m) => m.TimeSeriesOptionsEditor),
    load: () =>
      import("./TimeSeriesViz").then((m) => ({ default: m.TimeSeriesViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.stat),
    icon: Hash,
    order: 1,
    OptionsEditor: lazyEditor((m) => m.StatOptionsEditor),
    contentHeight: statContentHeight,
    load: () => import("./StatViz").then((m) => ({ default: m.StatViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.gauge),
    icon: Gauge,
    order: 2,
    OptionsEditor: lazyEditor((m) => m.GaugeOptionsEditor),
    contentHeight: gaugeContentHeight,
    load: () => import("./GaugeViz").then((m) => ({ default: m.GaugeViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.bargauge),
    icon: BarChart3,
    order: 3,
    OptionsEditor: lazyEditor((m) => m.BarGaugeOptionsEditor),
    contentHeight: barGaugeContentHeight,
    load: () =>
      import("./BarGaugeViz").then((m) => ({ default: m.BarGaugeViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.status),
    icon: Activity,
    order: 4,
    OptionsEditor: lazyEditor((m) => m.StatusOptionsEditor),
    contentHeight: "auto",
    load: () => import("./StatusViz").then((m) => ({ default: m.StatusViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.table),
    icon: Table2,
    order: 5,
    OptionsEditor: lazyEditor((m) => m.TableOptionsEditor),
    contentHeight: "auto",
    load: () => import("./TableViz").then((m) => ({ default: m.TableViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.logs),
    icon: ScrollText,
    order: 6,
    OptionsEditor: lazyEditor((m) => m.LogsOptionsEditor),
    contentHeight: "auto",
    load: () => import("./LogsViz").then((m) => ({ default: m.LogsViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.text),
    icon: Type,
    order: 7,
    OptionsEditor: lazyEditor((m) => m.TextOptionsEditor),
    contentHeight: "auto",
    load: () => import("./TextViz").then((m) => ({ default: m.TextViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.section),
    newPanelTitle: "New section",
    icon: LetterH,
    order: 8,
    OptionsEditor: lazyEditor((m) => m.SectionOptionsEditor),
    load: () => import("./LayoutViz").then((m) => ({ default: m.SectionViz })),
  }),
  defineDashboardVisualization({
    scope,
    ...vizMeta(BUILTIN_VISUALIZATION_SPECS.divider),
    icon: Minus,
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
