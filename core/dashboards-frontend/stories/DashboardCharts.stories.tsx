import type { Meta, StoryObj } from "@storybook/react";
import React, { useLayoutEffect, useRef, useState } from "react";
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
import { LogsViz } from "../src/visualizations/LogsViz";
import { StatViz } from "../src/visualizations/StatViz";
import { StatusViz } from "../src/visualizations/StatusViz";
import { TableViz } from "../src/visualizations/TableViz";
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
}> = ({ width = 620, height = 260, children }) => {
  // The panel is as wide as asked, or as the window: like a grid cell on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(width);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setRoom(element.offsetWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={box}
      className="max-w-full shrink-0 overflow-hidden rounded-lg border border-border bg-card p-2"
      style={{ width, height }}
    >
      {children({ width: room - 16, height: height - 16, timeRange })}
    </div>
  );
};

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
  return ready ? (
    <figure className="space-y-2">
      {children}
      <figcaption className="text-xs text-muted-foreground">Time zone: {zone}</figcaption>
    </figure>
  ) : null;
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
    <div className="flex flex-wrap gap-4">
      <StatPanel frames={[]} options={{ unit: "ms" }} />
      <StatPanel frames={frame({ id: "a", name: "One", unit: "ms", points: [{ t: NOW, v: 12.5 }] })} options={{ unit: "ms" }} />
    </div>
  ),
};

export const StatHugeAndTinyValues: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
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
    <div className="flex flex-wrap gap-4">
      {[34, 78, 96].map((v) => (
        <GaugePanel key={v} frames={frame({ id: "cpu", name: "CPU", unit: "percent", points: [{ t: NOW, v }] })} options={{ unit: "percent" }} />
      ))}
    </div>
  ),
};

export const GaugeEdges: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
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
      <div className="flex flex-wrap gap-4">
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
    <div className="flex flex-wrap gap-4">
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
  parameters: { themePane: "dark" },
  render: () => (
    <TimeSeriesPanel
      frames={frame(latency, series({ id: "p95", name: "p95 latency", unit: "ms", base: 260, amp: 70 }))}
      options={{ unit: "ms", style: "area" }}
    />
  ),
};

export const DarkThemeManySeries: Story = {
  parameters: { themePane: "dark" },
  render: () => (
    <TimeSeriesPanel
      height={340}
      frames={frame(
        ...Array.from({ length: 12 }, (_, i) =>
          series({ id: `d${i}`, name: `node-${String(i + 1).padStart(2, "0")}`, unit: "ms", base: 60 + i * 9, amp: 12 }),
        ),
      )}
      options={{ unit: "ms", style: "line" }}
    />
  ),
};

const regions = ({ count, other }: { count: number; other?: number }): DataFrame[] =>
  frame(
    ...Array.from({ length: count }, (_, i) =>
      series({
        id: `r${i}`,
        name: `region=eu-central-${i + 1}`,
        unit: "count",
        base: 400 - i * 30,
        amp: 30,
        points: 24,
      }),
    ),
    ...(other === undefined
      ? []
      : [
          {
            ...series({ id: "other", name: `Other (${other})`, unit: "count", base: 260, amp: 30, points: 24 }),
            otherCount: other,
          },
        ]),
  );

/**
 * Ten series in a small panel. The legend keeps whole rows, says how many are
 * left and opens the full list. The shared `region=` is not repeated.
 */
export const TimeSeriesTenSeriesSmallPanel: Story = {
  render: () => (
    <TimeSeriesPanel width={320} height={200} frames={regions({ count: 10 })} options={{ style: "line" }} />
  ),
};

/** 14 values: the nine largest and the sum of the rest, so the stack is the total. */
export const TimeSeriesStackedWithOther: Story = {
  render: () => (
    <TimeSeriesPanel
      height={320}
      frames={regions({ count: 9, other: 5 })}
      options={{ style: "bars", stacked: true }}
    />
  ),
};

/** One value every five minutes is a line; a missing hour is a hole in it. */
export const TimeSeriesFiveMinuteMetric: Story = {
  render: () => (
    <TimeSeriesPanel
      frames={frame({
        id: "temp",
        name: "Queue depth",
        unit: "count",
        points: Array.from({ length: 288 }, (_, i) => ({
          t: NOW - (288 - i) * 300_000,
          v: 40 + Math.sin(i / 20) * 15 + wobble(i) / 4,
        })).filter((_, i) => i < 150 || i >= 162),
      })}
      options={{ style: "line" }}
    />
  ),
};

/** More rows than fit scroll from the first one; more values than fit are counted. */
export const PanelsWithMoreThanFits: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <Panel width={320} height={136}>
        {(size) => <BarGaugeViz frames={regions({ count: 12 })} options={{}} {...size} />}
      </Panel>
      <Panel width={320} height={260}>
        {(size) => <StatViz frames={regions({ count: 14 })} options={{}} {...size} />}
      </Panel>
      <Panel width={320} height={260}>
        {(size) => <GaugeViz frames={regions({ count: 9, other: 5 })} options={{ max: 500 }} {...size} />}
      </Panel>
    </div>
  ),
};

/** The panel says that the query has more lines than it loaded. */
export const LogsCutAtTheLimit: Story = {
  render: () => (
    <Panel width={520} height={180}>
      {(size) => (
        <LogsViz
          frames={[
            {
              kind: "logs",
              notice: "Newest 100 lines shown, there are older ones.",
              entries: Array.from({ length: 12 }, (_, i) => ({
                id: String(i),
                ts: NOW - i * 60_000,
                level: i % 4 === 0 ? ("error" as const) : ("info" as const),
                message: `request ${i} finished`,
                attributes: { "http.method": "GET" },
                omittedAttributes: 5,
              })),
            },
          ]}
          options={{}}
          {...size}
        />
      )}
    </Panel>
  ),
};

/** A state with a word of its own (`labelKey`): the sign and color stay those of the status. */
export const StatusWithItsOwnWord: Story = {
  render: () => {
    const frames: DataFrame[] = [
      {
        kind: "table",
        columns: [
          { key: "slo", label: "SLO", type: "string" },
          { key: "status", label: "Status", type: "status", labelKey: "statusText" },
          { key: "left", label: "Downtime left", type: "number", unit: "percent" },
        ],
        rows: [
          { slo: "99.9% over 30 days", status: "degraded", statusText: "SLO missed", left: 0 },
          { slo: "95% over 30 days", status: "healthy", statusText: "On target", left: 95 },
          { slo: "99% over 7 days", status: "nodata", statusText: "No data", left: null },
        ],
      },
    ];
    return (
      <div className="flex flex-wrap gap-4">
        <Panel width={480} height={200}>
          {(size) => <TableViz frames={frames} options={{}} {...size} />}
        </Panel>
        <Panel width={320} height={200}>
          {(size) => <StatusViz frames={frames} options={{}} {...size} />}
        </Panel>
      </div>
    );
  },
};
