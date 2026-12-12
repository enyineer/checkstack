import type { Meta, StoryObj } from "@storybook/react";
import React, { useLayoutEffect, useState } from "react";
import {
  getTimeZonePreference,
  setTimeZonePreference,
} from "@checkstack/ui";
import type {
  DataFrame,
  TimeSeries,
  VisualizationProps,
} from "@checkstack/dashboards-common";
import { BarGaugeViz } from "../src/visualizations/BarGaugeViz";
import { GaugeViz } from "../src/visualizations/GaugeViz";
import { StatViz } from "../src/visualizations/StatViz";
import { TimeSeriesViz } from "../src/visualizations/TimeSeriesViz";

/**
 * The dashboard panel visualizations that draw charts. They render from plain
 * `frames` + `options` (the same props the dashboard grid passes), so every
 * panel kind and its edge cases can be inspected here without a backend.
 */
const meta: Meta = {
  title: "Dashboards/Chart panels",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const NOW = Date.UTC(2026, 5, 15, 12, 0);
const HOUR = 3_600_000;
const timeRange = { from: new Date(NOW - 24 * HOUR), to: new Date(NOW) };

/** Deterministic wobble so reloads look identical. */
function wobble(i: number): number {
  return ((i * 7919) % 17) - 8;
}

function series({
  id,
  name,
  unit,
  base,
  amp,
  points = 48,
  gap,
}: {
  id: string;
  name: string;
  unit?: string;
  base: number;
  amp: number;
  points?: number;
  gap?: [number, number];
}): TimeSeries {
  return {
    id,
    name,
    unit,
    points: Array.from({ length: points }, (_, i) => ({
      t: NOW - (points - i) * (24 * HOUR / points),
      v:
        gap && i >= gap[0] && i < gap[1]
          ? null
          : Math.max(0, base + Math.sin(i / 4) * amp + wobble(i) * (amp / 20)),
    })),
  };
}

const frame = (...s: TimeSeries[]): DataFrame[] => [{ kind: "timeseries", series: s }];

const Panel: React.FC<{
  width?: number;
  height?: number;
  children: (props: Pick<VisualizationProps, "width" | "height" | "timeRange">) => React.ReactNode;
}> = ({ width = 620, height = 260, children }) => (
  <div
    className="overflow-hidden rounded-lg border border-border bg-card p-2"
    style={{ width, height }}
  >
    {children({ width: width - 16, height: height - 16, timeRange })}
  </div>
);

function TimeSeriesPanel({
  frames,
  options = {},
  width,
  height,
}: {
  frames: DataFrame[];
  options?: Record<string, unknown>;
  width?: number;
  height?: number;
}) {
  return (
    <Panel width={width} height={height}>
      {(size) => <TimeSeriesViz frames={frames} options={options} {...size} />}
    </Panel>
  );
}

const latency = series({ id: "p50", name: "p50 latency", unit: "ms", base: 140, amp: 40 });

export const TimeSeriesArea: Story = {
  render: () => <TimeSeriesPanel frames={frame(latency)} options={{ unit: "ms", style: "area" }} />,
};

export const TimeSeriesLinesTwoSeries: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(latency, series({ id: "p95", name: "p95 latency", unit: "ms", base: 260, amp: 70 }))}
      options={{ unit: "ms", style: "line" }}
    />
  ),
};

export const TimeSeriesBarsStacked: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(
        series({ id: "ok", name: "2xx", unit: "reqps", base: 900, amp: 120, points: 24 }),
        series({ id: "client", name: "4xx", unit: "reqps", base: 60, amp: 20, points: 24 }),
        series({ id: "server", name: "5xx", unit: "reqps", base: 8, amp: 6, points: 24 }),
      )}
      options={{ style: "bars", stacked: true, unit: "reqps" }}
    />
  ),
};

/** Shows its children with the display time zone set to `zone`, then restores it. */
const ZoneScope: React.FC<{ zone: string; children: React.ReactNode }> = ({ zone, children }) => {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = getTimeZonePreference();
    setTimeZonePreference({ preference: zone });
    setReady(true);
    return () => setTimeZonePreference({ preference: previous });
  }, [zone]);
  return ready ? <>{children}</> : null;
};

/**
 * 14 series: ten distinct hues, then the same hues dashed (the legend swatch
 * shows the dash). The legend rows are buttons: Tab to one and press Enter to
 * show only that series, Shift+Enter to toggle it.
 */
export const TimeSeriesManySeries: Story = {
  render: () => (
    <TimeSeriesPanel
      height={340}
      frames={frame(
        ...Array.from({ length: 14 }, (_, i) =>
          series({ id: `s${i}`, name: `checkout-service-instance-${i + 1}.eu-central`, unit: "ms", base: 80 + i * 12, amp: 15 }),
        ),
      )}
      options={{ unit: "ms", style: "line", legend: "bottom" }}
    />
  ),
};

/** Twelve series, round y ticks and a legend with a swatch per row. */
export const TimeSeriesTwelveSeriesPalette: Story = {
  render: () => (
    <TimeSeriesPanel
      height={340}
      frames={frame(
        ...Array.from({ length: 12 }, (_, i) =>
          series({ id: `n${i}`, name: `node-${String(i + 1).padStart(2, "0")}`, unit: "ms", base: 60 + i * 9, amp: 12 }),
        ),
      )}
      options={{ unit: "ms", style: "line", legend: "bottom" }}
    />
  ),
};

/** Side legend on a wide panel, with the value columns. */
export const TimeSeriesSideLegendWide: Story = {
  render: () => (
    <TimeSeriesPanel
      width={980}
      height={320}
      frames={frame(
        ...Array.from({ length: 8 }, (_, i) =>
          series({ id: `r${i}`, name: `region-${i + 1}`, unit: "ms", base: 90 + i * 15, amp: 20 }),
        ),
      )}
      options={{ unit: "ms", style: "line", legend: "right" }}
    />
  ),
};

/** Stacked areas: the tooltip ends with the total. */
export const TimeSeriesStackedAreas: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(
        series({ id: "a", name: "api", unit: "reqps", base: 400, amp: 80 }),
        series({ id: "b", name: "web", unit: "reqps", base: 250, amp: 50 }),
        series({ id: "c", name: "worker", unit: "reqps", base: 120, amp: 30 }),
      )}
      options={{ unit: "reqps", style: "area", stacked: true, fillOpacity: 60 }}
    />
  ),
};

/** Threshold zones as shaded areas instead of lines. */
export const TimeSeriesThresholdAreas: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(latency)}
      options={{
        unit: "ms",
        style: "line",
        thresholds: { mode: "absolute", base: "ok", steps: [{ value: 160, color: "warn" }, { value: 190, color: "down" }] },
        thresholdDisplay: "area",
      }}
    />
  ),
};

/** 5,000 points per series: decimated to the plot's pixels, spikes kept, one path per series. */
export const TimeSeriesHugeSeries: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(
        series({ id: "a", name: "ingest", unit: "ms", base: 120, amp: 40, points: 5000 }),
        series({ id: "b", name: "export", unit: "ms", base: 200, amp: 60, points: 5000 }),
      )}
      options={{ unit: "ms", style: "line", lineWidth: 1 }}
    />
  ),
};

/** The same series with the time zone set to UTC: ticks, tooltip and the axis title say UTC. */
export const TimeSeriesUtcTimeZone: Story = {
  render: () => (
    <ZoneScope zone="utc">
      <TimeSeriesPanel frames={frame(latency)} options={{ unit: "ms", style: "area" }} />
    </ZoneScope>
  ),
};

/** A named zone (UTC+9 in summer and winter) shifts the round ticks accordingly. */
export const TimeSeriesNamedTimeZone: Story = {
  render: () => (
    <ZoneScope zone="Asia/Tokyo">
      <TimeSeriesPanel frames={frame(latency)} options={{ unit: "ms", style: "area" }} />
    </ZoneScope>
  ),
};

export const TimeSeriesGapsDisconnected: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(series({ id: "a", name: "Throughput", unit: "reqps", base: 500, amp: 90, gap: [14, 24] }))}
      options={{ unit: "reqps", style: "line", connectNulls: false }}
    />
  ),
};

export const TimeSeriesNoData: Story = {
  render: () => <TimeSeriesPanel frames={[]} options={{ unit: "ms" }} />,
};

export const TimeSeriesSinglePoint: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame({ id: "a", name: "One sample", unit: "ms", points: [{ t: NOW - HOUR, v: 120 }] })}
      options={{ unit: "ms", style: "line" }}
    />
  ),
};

export const TimeSeriesAllZero: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(series({ id: "a", name: "Errors", unit: "count", base: 0, amp: 0 }))}
      options={{ unit: "count", style: "area" }}
    />
  ),
};

/** Billions (bytes) with threshold lines: the axis uses KB / MB / GB, not raw digits. */
export const TimeSeriesVeryLargeValuesWithThresholds: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(series({ id: "disk", name: "Disk used", unit: "bytes", base: 3_000_000_000, amp: 400_000_000 }))}
      options={{
        unit: "bytes",
        style: "area",
        thresholds: { mode: "absolute", base: "ok", steps: [{ value: 3_300_000_000, color: "warn" }, { value: 3_400_000_000, color: "down" }] },
        thresholdDisplay: "line",
      }}
    />
  ),
};

export const TimeSeriesVerySmallValues: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame(series({ id: "r", name: "Error ratio", unit: "none", base: 0.002, amp: 0.001 }))}
      options={{ unit: "none", style: "line", decimals: 4 }}
    />
  ),
};

export const TimeSeriesNarrowPanel: Story = {
  render: () => <TimeSeriesPanel width={300} height={200} frames={frame(latency)} options={{ unit: "ms" }} />,
};

const StatPanel: React.FC<{ frames: DataFrame[]; options?: Record<string, unknown> }> = ({ frames, options = {} }) => (
  <Panel width={240} height={140}>
    {(size) => <StatViz frames={frames} options={options} {...size} />}
  </Panel>
);

export const StatWithSparkline: Story = {
  render: () => <StatPanel frames={frame(latency)} options={{ unit: "ms", reducer: "last", graphMode: "area" }} />,
};

export const StatNoDataAndSinglePoint: Story = {
  render: () => (
    <div className="flex gap-4">
      <StatPanel frames={[]} options={{ unit: "ms" }} />
      <StatPanel frames={frame({ id: "a", name: "One", unit: "ms", points: [{ t: NOW, v: 12.5 }] })} options={{ unit: "ms" }} />
    </div>
  ),
};

export const StatHugeAndTinyValues: Story = {
  render: () => (
    <div className="flex gap-4">
      <StatPanel
        frames={frame(series({ id: "a", name: "Bytes", unit: "bytes", base: 4_200_000_000_000, amp: 1e11 }))}
        options={{ unit: "bytes" }}
      />
      <StatPanel
        frames={frame(series({ id: "b", name: "Latency", unit: "ms", base: 0.4, amp: 0.1 }))}
        options={{ unit: "ms" }}
      />
    </div>
  ),
};

const GaugePanel: React.FC<{ frames: DataFrame[]; options?: Record<string, unknown> }> = ({ frames, options = {} }) => (
  <Panel width={260} height={200}>
    {(size) => <GaugeViz frames={frames} options={options} {...size} />}
  </Panel>
);

export const GaugeThresholds: Story = {
  render: () => (
    <div className="flex gap-4">
      {[34, 78, 96].map((v) => (
        <GaugePanel key={v} frames={frame({ id: "cpu", name: "CPU", unit: "percent", points: [{ t: NOW, v }] })} options={{ unit: "percent" }} />
      ))}
    </div>
  ),
};

export const GaugeEdges: Story = {
  render: () => (
    <div className="flex gap-4">
      <GaugePanel frames={frame({ id: "z", name: "Zero", unit: "percent", points: [{ t: NOW, v: 0 }] })} options={{ unit: "percent" }} />
      <GaugePanel frames={frame({ id: "o", name: "Over max", unit: "percent", points: [{ t: NOW, v: 140 }] })} options={{ unit: "percent" }} />
      <GaugePanel frames={[]} options={{ unit: "percent" }} />
    </div>
  ),
};

export const BarGaugeSegmentedAndBasic: Story = {
  render: () => {
    const frames = frame(
      ...["api", "worker", "scheduler", "ingest", "billing-reconciliation-service-with-a-long-name"].map((name, i) =>
        ({ id: name, name, unit: "percent", points: [{ t: NOW, v: 95 - i * 17 }] }),
      ),
    );
    return (
      <div className="flex gap-4">
        <Panel width={380} height={240}>
          {(size) => <BarGaugeViz frames={frames} options={{ unit: "percent", max: 100, thresholds: { mode: "absolute", base: "ok", steps: [{ value: 60, color: "warn" }, { value: 85, color: "down" }] } }} {...size} />}
        </Panel>
        <Panel width={380} height={240}>
          {(size) => <BarGaugeViz frames={frames} options={{ unit: "percent", max: 100, displayMode: "basic" }} {...size} />}
        </Panel>
      </div>
    );
  },
};

export const BarGaugeEmptyAndSingle: Story = {
  render: () => (
    <div className="flex gap-4">
      <Panel width={300} height={160}>
        {(size) => <BarGaugeViz frames={[]} options={{ unit: "percent" }} {...size} />}
      </Panel>
      <Panel width={300} height={160}>
        {(size) => (
          <BarGaugeViz
            frames={frame({ id: "a", name: "Only one", unit: "bytes", points: [{ t: NOW, v: 1_500_000 }] })}
            options={{ unit: "bytes" }}
            {...size}
          />
        )}
      </Panel>
    </div>
  ),
};

export const DarkTheme: Story = {
  render: () => (
    <div className="dark rounded-xl border bg-background p-4 text-foreground">
      <TimeSeriesPanel
        frames={frame(latency, series({ id: "p95", name: "p95 latency", unit: "ms", base: 260, amp: 70 }))}
        options={{ unit: "ms", style: "area" }}
      />
    </div>
  ),
};

export const DarkThemeManySeries: Story = {
  render: () => (
    <div className="dark rounded-xl border bg-background p-4 text-foreground">
      <TimeSeriesPanel
        height={340}
        frames={frame(
          ...Array.from({ length: 12 }, (_, i) =>
            series({ id: `d${i}`, name: `node-${String(i + 1).padStart(2, "0")}`, unit: "ms", base: 60 + i * 9, amp: 12 }),
          ),
        )}
        options={{ unit: "ms", style: "line" }}
      />
    </div>
  ),
};
