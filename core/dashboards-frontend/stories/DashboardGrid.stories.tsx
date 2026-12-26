import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { staticRead } from "@checkstack/frontend-api";
import type {
  DashboardDataSourceMetadata,
  DataFrame,
  Panel,
  VisualizationProps,
} from "@checkstack/dashboards-common";
import { DashboardGrid } from "../src/components/DashboardGrid";
import { PanelViewDialog } from "../src/components/PanelViewDialog";
import type {
  RegisteredDataSource,
  RegisteredVisualization,
} from "../src/hooks/registries";
import { BarGaugeViz } from "../src/visualizations/BarGaugeViz";
import { GaugeViz } from "../src/visualizations/GaugeViz";
import { SectionViz } from "../src/visualizations/LayoutViz";
import { StatViz } from "../src/visualizations/StatViz";
import { StatusViz } from "../src/visualizations/StatusViz";
import { TableViz } from "../src/visualizations/TableViz";
import { TextViz } from "../src/visualizations/TextViz";
import { TimeSeriesViz } from "../src/visualizations/TimeSeriesViz";
import { builtinVisualizations } from "../src/visualizations/builtins";

/**
 * The dashboard grid with every kind of panel. Below 720 px the panels stand in
 * one column: charts keep their height, everything else is as tall as its
 * content.
 */
const meta: Meta = {
  title: "Dashboards/Grid",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const NOW = Date.UTC(2026, 5, 15, 12, 0);
const HOUR = 3_600_000;

const COMPONENTS: Record<string, React.ComponentType<VisualizationProps>> = {
  "dashboards.timeseries": TimeSeriesViz,
  "dashboards.stat": StatViz,
  "dashboards.gauge": GaugeViz,
  "dashboards.bargauge": BarGaugeViz,
  "dashboards.status": StatusViz,
  "dashboards.table": TableViz,
  "dashboards.text": TextViz,
  "dashboards.section": SectionViz,
};
const visualizations = new Map<string, RegisteredVisualization>(
  builtinVisualizations.flatMap(({ metadata }) => {
    const Component = metadata && COMPONENTS[metadata.id];
    return metadata && Component
      ? [[metadata.id, { metadata, Component }] as const]
      : [];
  }),
);

function region({ name, base, unit }: { name: string; base: number; unit?: string }) {
  return {
    id: name,
    name,
    unit,
    points: Array.from({ length: 48 }, (_, i) => ({
      t: NOW - (48 - i) * (HOUR / 2),
      v: Math.round(base + Math.sin(i / 4) * base * 0.2),
    })),
  };
}

const FRAMES: Record<string, DataFrame[]> = {
  requests: [
    {
      kind: "timeseries",
      series: [region({ name: "eu", base: 420 }), region({ name: "us", base: 260 })],
    },
  ],
  latency: [
    { kind: "timeseries", series: [region({ name: "Latency", base: 182, unit: "ms" })] },
  ],
  checks: [
    {
      kind: "table",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "status", label: "Status", type: "status" },
      ],
      rows: [
        { name: "Checkout API", status: "healthy" },
        { name: "Payments API", status: "unhealthy" },
      ],
    },
  ],
  empty: [],
};

const metadata: DashboardDataSourceMetadata = {
  id: "story",
  label: "Example data",
  description: "Fixed data.",
  produces: ["timeseries", "table"],
  defaultQuery: () => ({}),
  normalizeQuery: (query) => query,
  describeQuery: () => "Example",
  useQueryData: ({ query }) => {
    if (query.data === "failed") {
      return staticRead({ state: "error", error: new Error("The metric stream was deleted.") });
    }
    if (query.data === "denied") return staticRead({ state: "denied" });
    if (query.data === "loading") return staticRead({ state: "loading" });
    return staticRead({ state: "ready", data: FRAMES[String(query.data)] ?? [] });
  },
};
const dataSources = new Map<string, RegisteredDataSource>([
  ["story", { metadata, Editor: () => null }],
]);

function panel({
  type,
  title,
  at: [x, y, w, h],
  data = [],
  options = {},
}: {
  type: string;
  title: string;
  at: [number, number, number, number];
  data?: string[];
  options?: Record<string, unknown>;
}): Panel {
  return {
    id: title,
    type: `dashboards.${type}`,
    title,
    gridPos: { x, y, w, h },
    queries: data.map((name, i) => ({
      refId: String.fromCodePoint(65 + i),
      dataSourceId: "story",
      query: { data: name },
      hidden: false,
    })),
    options,
  };
}

const PANELS: Panel[] = [
  panel({ type: "text", title: "Runbook", at: [0, 0, 24, 3], options: { markdown: "On call: open the **runbook** first." } }),
  panel({ type: "status", title: "Checks", at: [0, 3, 8, 6], data: ["checks"] }),
  panel({ type: "stat", title: "Latency", at: [8, 3, 8, 6], data: ["latency"], options: { unit: "ms" } }),
  panel({ type: "gauge", title: "Load", at: [16, 3, 8, 6], data: ["latency"], options: { min: 0, max: 400 } }),
  panel({ type: "timeseries", title: "Requests by region", at: [0, 9, 12, 8], data: ["requests"] }),
  panel({ type: "bargauge", title: "Requests now", at: [12, 9, 12, 8], data: ["requests"], options: { max: 600 } }),
];

/** One panel for each reason to show no data, and one that shows only a part. */
const STATES: Panel[] = [
  panel({ type: "stat", title: "Nothing recorded", at: [0, 0, 8, 6], data: ["empty"] }),
  panel({ type: "stat", title: "Not allowed", at: [8, 0, 8, 6], data: ["denied"] }),
  panel({ type: "stat", title: "Failed", at: [16, 0, 8, 6], data: ["failed"] }),
  panel({ type: "timeseries", title: "One query failed", at: [0, 6, 12, 8], data: ["requests", "failed"] }),
  panel({ type: "timeseries", title: "Loading", at: [12, 6, 12, 8], data: ["loading"] }),
];

const Grid: React.FC<{ panels: Panel[]; width?: number; editing?: boolean }> = ({
  panels,
  width,
  editing = false,
}) => (
  <div style={{ width, maxWidth: "100%" }}>
    <DashboardGrid
      panels={panels}
      systemId="story"
      timeRange={{ from: new Date(NOW - 24 * HOUR), to: new Date(NOW) }}
      dataSources={dataSources}
      visualizations={visualizations}
      widgets={new Map()}
      editing={editing}
      onView={() => {}}
    />
  </div>
);

export const Wide: Story = { render: () => <Grid panels={PANELS} /> };

export const Phone: Story = { render: () => <Grid panels={PANELS} width={358} /> };

export const PhoneEditing: Story = {
  render: () => <Grid panels={PANELS.slice(0, 3)} width={358} editing />,
};

export const EmptyDeniedFailed: Story = { render: () => <Grid panels={STATES} /> };

export const EmptyDeniedFailedPhone: Story = {
  render: () => <Grid panels={STATES} width={358} />,
};

const Viewed: React.FC<{ panel: Panel }> = ({ panel: shown }) => (
  <PanelViewDialog
    panel={shown}
    onClose={() => {}}
    systemId="story"
    timeRange={{ from: new Date(NOW - 24 * HOUR), to: new Date(NOW) }}
    dataSources={dataSources}
    visualizations={visualizations}
  />
);

/** "View" on a status panel: the dialog is as tall as its rows. */
export const ViewStatusPanel: Story = { render: () => <Viewed panel={PANELS[1]} /> };

/** "View" on a chart: it fills the dialog. */
export const ViewChart: Story = { render: () => <Viewed panel={PANELS[4]} /> };
