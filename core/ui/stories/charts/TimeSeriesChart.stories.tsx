import type { Meta, StoryObj } from "@storybook/react";
import React from "react";
import { TimeSeriesChart } from "../../src/components/charts";
import {
  formatMetricUnitValue,
  getTimeZonePreference,
  setTimeZonePreference,
} from "../../src/formatting";
import {
  availabilitySeries,
  denseSeries,
  flatSeries,
  latencySeries,
  multiDaySeries,
  p95Series,
} from "./sample-data";
import { LowPowerScope } from "./LowPowerScope";

const p50 = latencySeries();
const p95 = p95Series({ p50 });

const meta: Meta<typeof TimeSeriesChart> = {
  title: "Charts/TimeSeriesChart",
  component: TimeSeriesChart,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof TimeSeriesChart>;

const formatMs = (v: number) => `${Math.round(v)} ms`;

/** Theme panel: renders the same chart on light and dark surfaces. */
const DualTheme: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="grid gap-4 sm:grid-cols-2">
    <div className="light rounded-xl border bg-surface p-4 text-foreground">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">Light</p>
      {children}
    </div>
    <div className="dark rounded-xl border bg-surface p-4 text-foreground">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">Dark</p>
      {children}
    </div>
  </div>
);

export const P50WithP95: Story = {
  args: {
    primary: { id: "p50", label: "p50 latency", points: p50 },
    secondary: { id: "p95", label: "p95 latency", points: p95 },
    formatY: formatMs,
    height: 240,
  },
};

export const WithHealthyBandAndSlo: Story = {
  args: {
    primary: { id: "p50", label: "p50 latency", points: p50 },
    secondary: { id: "p95", label: "p95 latency", points: p95 },
    healthyBand: { from: 0, to: 180 },
    referenceLine: { value: 250, label: "SLO 250ms", tone: "warn" },
    formatY: formatMs,
    height: 240,
  },
};

export const PrimaryOnly: Story = {
  args: {
    primary: { id: "p50", label: "median latency", points: p50 },
    formatY: formatMs,
    height: 200,
  },
};

export const WithGap: Story = {
  args: {
    primary: {
      id: "p50",
      label: "median latency",
      points: p50.map((p, i) => (i > 18 && i < 24 ? { x: p.x, y: null } : p)),
    },
    formatY: formatMs,
    height: 200,
  },
};

export const Empty: Story = {
  args: {
    primary: { id: "p50", label: "median latency", points: [] },
    height: 200,
  },
};

export const LightAndDark: Story = {
  render: () => (
    <DualTheme>
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50 latency", points: p50 }}
        secondary={{ id: "p95", label: "p95 latency", points: p95 }}
        healthyBand={{ from: 0, to: 180 }}
        referenceLine={{ value: 250, label: "SLO 250ms", tone: "warn" }}
        formatY={formatMs}
        height={220}
      />
    </DualTheme>
  ),
};

const formatMsUnit = (value: number) => formatMetricUnitValue({ value, unit: "ms" });

/** A week of hourly buckets: the time axis switches to date labels with ticks on local midnight. */
export const MultiDayAxis: Story = {
  args: {
    primary: { id: "p50", label: "Median latency", points: multiDaySeries() },
    formatY: formatMsUnit,
    height: 220,
  },
};

/** One sample: no segment to draw, so it renders as a dot (and the tooltip still works). */
export const SinglePoint: Story = {
  args: {
    primary: {
      id: "p50",
      label: "Median latency",
      points: [{ x: Date.UTC(2026, 5, 15, 9, 30), y: 142 }],
    },
    formatY: formatMsUnit,
    height: 200,
  },
};

/** All zero: the axis still gets real ticks (0..1), never a collapsed line. */
export const AllZero: Story = {
  args: {
    primary: { id: "errors", label: "Errors", points: flatSeries({ value: 0 }) },
    integerTicks: true,
    height: 200,
  },
};

/** A constant non-zero value draws a centered flat line with ticks around it. */
export const FlatLine: Story = {
  args: {
    primary: { id: "p50", label: "Median latency", points: flatSeries({ value: 120 }) },
    formatY: formatMsUnit,
    height: 200,
  },
};

/** Null runs break the line; a single sample between gaps is drawn as a dot. */
export const GapsAndIsolatedPoints: Story = {
  args: {
    primary: {
      id: "p50",
      label: "Median latency",
      points: p50.map((p, i) => {
        if (i < 4 || (i > 14 && i < 18) || (i > 30 && i < 33) || i > 42) {
          return { x: p.x, y: null };
        }
        return p;
      }),
    },
    formatY: formatMsUnit,
    height: 200,
  },
};

/** 2 000 raw points: stays a single cheap polyline; hover still snaps to the nearest sample. */
export const DenseSeries: Story = {
  args: {
    primary: { id: "p50", label: "Latency (30 s samples)", points: denseSeries() },
    formatY: formatMsUnit,
    height: 220,
  },
};

/** Seconds-scale values: the unit formatter switches ms -> s on the axis. */
export const VeryLargeValues: Story = {
  args: {
    primary: {
      id: "dur",
      label: "Job duration",
      points: p50.map((p) => ({ x: p.x, y: p.y === null ? null : p.y * 1800 })),
    },
    formatY: formatMsUnit,
    height: 200,
  },
};

/** Sub-unit values: ticks pick as many decimals as the step needs, never duplicate labels. */
export const VerySmallValues: Story = {
  args: {
    primary: {
      id: "rate",
      label: "Error ratio",
      points: p50.map((p) => ({ x: p.x, y: p.y === null ? null : p.y / 40_000 })),
    },
    height: 200,
  },
};

/** Negative values are never clipped (zero floor only ADDS zero to the range). */
export const NegativeValues: Story = {
  args: {
    primary: {
      id: "delta",
      label: "Clock drift",
      points: p50.map((p) => ({ x: p.x, y: p.y === null ? null : p.y - 130 })),
    },
    formatY: (value) => `${value} ms`,
    height: 200,
  },
};

/** Percentages near 100: zero floor off, target line, 3-decimal tooltip. */
export const AvailabilityPercentWithTarget: Story = {
  args: {
    primary: { id: "avail", label: "Availability", points: availabilitySeries() },
    referenceLine: { value: 99.9, label: "Target 99.9%", tone: "down" },
    zeroFloor: false,
    yTicks: 3,
    formatY: (value) => formatMetricUnitValue({ value, unit: "%" }),
    height: 180,
  },
};

/** Whole-number ticks for counts: never "0.5 occurrences". */
export const IntegerCounts: Story = {
  args: {
    primary: {
      id: "occ",
      label: "Occurrences",
      points: p50.map((p, i) => ({ x: p.x, y: i % 7 === 0 ? 1 : 0 })),
    },
    integerTicks: true,
    height: 180,
  },
};

/** Long series labels wrap in the legend and truncate nowhere. */
export const LongSeriesLabels: Story = {
  args: {
    primary: {
      id: "p50",
      label: "checkout-service /api/v2/orders/{orderId}/line-items average latency",
      points: p50,
    },
    secondary: {
      id: "p95",
      label: "checkout-service /api/v2/orders/{orderId}/line-items 95th percentile latency",
      points: p95,
    },
    formatY: formatMsUnit,
    height: 200,
  },
};

/** Narrow container: tick density follows the measured width. */
export const NarrowContainer: Story = {
  render: () => (
    <div className="w-[280px]">
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50 latency", points: p50 }}
        secondary={{ id: "p95", label: "p95 latency", points: p95 }}
        formatY={formatMsUnit}
        height={180}
      />
    </div>
  ),
};

/** Reduced-motion mode: the chart has no motion to begin with, the story pins that contract. */
export const LowPower: Story = {
  render: () => (
    <LowPowerScope>
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50 latency", points: p50 }}
        secondary={{ id: "p95", label: "p95 latency", points: p95 }}
        formatY={formatMsUnit}
        height={200}
      />
    </LowPowerScope>
  ),
};

/** Time zone set to UTC: the axis title (bottom left) and the tooltip name the zone. */
export const UtcTimeZone: Story = {
  decorators: [
    (Story) => {
      const [ready, setReady] = React.useState(false);
      React.useLayoutEffect(() => {
        const previous = getTimeZonePreference();
        setTimeZonePreference({ preference: "utc" });
        setReady(true);
        return () => setTimeZonePreference({ preference: previous });
      }, []);
      return ready ? <Story /> : <></>;
    },
  ],
  args: {
    primary: { id: "p50", label: "p50 latency", points: p50 },
    formatY: formatMs,
    height: 240,
  },
};

/** Bytes step in powers of 1024, seconds in 10, 15 or 30: never 976.6KB or 16.7 min. */
export const RoundStepsPerUnit: Story = {
  render: () => (
    <div className="grid gap-4 sm:grid-cols-2">
      {(
        [
          ["bytes", 3_600_000],
          ["s", 1500],
        ] as const
      ).map(([unit, scale]) => (
        <TimeSeriesChart
          key={unit}
          primary={{
            id: unit,
            label: unit,
            points: p50.map((p) => ({ x: p.x, y: p.y === null ? null : (p.y / 160) * scale })),
          }}
          unit={unit}
          formatY={(value) => formatMetricUnitValue({ value, unit })}
          height={192}
          ariaLabel={`Values in ${unit}`}
        />
      ))}
    </div>
  ),
};

/** The last points run along the target: its label moves away from them. */
export const TargetOnTheData: Story = {
  render: () => (
    <TimeSeriesChart
      primary={{
        id: "availability",
        label: "Availability",
        points: p50.map((p, i) => ({ x: p.x, y: i < 30 ? 99.3 + (i % 5) / 20 : 99.93 })),
      }}
      referenceLine={{ value: 99.9, label: "Target 99.9%", tone: "down" }}
      zeroFloor={false}
      maxValue={100}
      unit="%"
      formatY={(value) => formatMetricUnitValue({ value, unit: "%" })}
      height={192}
      ariaLabel="Availability with its target"
    />
  ),
};

/** Short values under a long zone name: the gutter fits both. */
export const LongZoneName: Story = {
  render: function Zoned() {
    const [ready, setReady] = React.useState(false);
    React.useLayoutEffect(() => {
      const previous = getTimeZonePreference();
      setTimeZonePreference({ preference: "Asia/Kolkata" });
      setReady(true);
      return () => setTimeZonePreference({ preference: previous });
    }, []);
    return ready ? (
      <TimeSeriesChart
        primary={{ id: "n", label: "Open", points: p50.map((p, i) => ({ x: p.x, y: i % 4 })) }}
        integerTicks
        height={192}
        ariaLabel="Open incidents in India time"
      />
    ) : (
      <></>
    );
  },
};
