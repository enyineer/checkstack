import type { Meta, StoryObj } from "@storybook/react";
import React, { useMemo, useState } from "react";
import {
  MultiSeriesChart,
  SeriesLegend,
  assignSeriesStyles,
  nextHiddenSet,
  type PlotSeries,
} from "../../src/components/charts";
import { formatMetricUnitValue } from "../../src/formatting";

const meta: Meta<typeof MultiSeriesChart> = {
  title: "Charts/MultiSeriesChart",
  component: MultiSeriesChart,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof MultiSeriesChart>;

const FROM = Date.UTC(2026, 5, 15, 0, 0);
const HOUR = 3_600_000;
const TO = FROM + 24 * HOUR;

function makeSeries({ count, points = 96 }: { count: number; points?: number }): Array<{ id: string; label: string; points: Array<{ x: number; y: number | null }> }> {
  return Array.from({ length: count }, (_, s) => ({
    id: `s${s}`,
    label: `service-${String(s + 1).padStart(2, "0")}`,
    points: Array.from({ length: points }, (_, i) => ({
      x: FROM + (i * 24 * HOUR) / points,
      y: Math.max(0, 40 + s * 11 + Math.sin(i / 7 + s) * 14 + ((i * 7919 + s * 31) % 13)),
    })),
  }));
}

/** Style + legend wiring, the way the dashboard panel does it. */
const Interactive: React.FC<{
  count: number;
  points?: number;
  kind?: "line" | "area" | "bars";
  stacked?: boolean;
  bucketMs?: number;
}> = ({ count, points, kind = "line", stacked, bucketMs }) => {
  const raw = useMemo(() => makeSeries({ count, points }), [count, points]);
  const styles = useMemo(() => assignSeriesStyles({ ids: raw.map((s) => s.id) }), [raw]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const series: PlotSeries[] = raw
    .filter((s) => !hidden.has(s.id))
    .map((s) => ({ ...s, color: styles.get(s.id)?.color ?? "", dash: styles.get(s.id)?.dash }));
  return (
    <div className="w-[720px] rounded-lg border border-border bg-card p-2">
      <MultiSeriesChart
        series={series}
        kind={kind}
        stacked={stacked}
        bucketMs={bucketMs}
        from={FROM}
        to={TO}
        height={240}
        formatY={(v) => formatMetricUnitValue({ value: v, unit: "ms" })}
      />
      <SeriesLegend
        className="pt-1"
        maxHeightPx={110}
        filled={kind === "bars"}
        hidden={hidden}
        items={raw.map((s) => ({ id: s.id, label: s.label, color: styles.get(s.id)?.color ?? "", dash: styles.get(s.id)?.dash }))}
        onToggle={({ id, isolate }) =>
          setHidden((prev) => nextHiddenSet({ hidden: prev, allIds: raw.map((s) => s.id), id, isolate }))
        }
        onShowAll={() => setHidden(new Set())}
      />
    </div>
  );
};

/** Ten distinct hues: none is a status colour. */
export const TenSeriesPalette: Story = { render: () => <Interactive count={10} /> };

/** Past ten series the hues repeat dashed; the legend swatch shows the dash. */
export const FourteenSeriesDashed: Story = { render: () => <Interactive count={14} /> };

export const StackedBars: Story = {
  render: () => <Interactive count={4} points={24} kind="bars" stacked bucketMs={HOUR} />,
};

export const StackedAreas: Story = {
  render: () => <Interactive count={4} kind="area" stacked />,
};

/** 20,000 points per series: decimated per pixel column, still one path each. */
export const TwentyThousandPoints: Story = {
  render: () => <Interactive count={3} points={20_000} />,
};

export const DarkTheme: Story = {
  render: () => (
    <div className="dark">
      <Interactive count={10} />
    </div>
  ),
};

/** 14 stacked series: a stripe pattern where the line would have a dash. */
export const FourteenSeriesBars: Story = {
  render: () => <Interactive count={14} points={24} kind="bars" stacked bucketMs={HOUR} />,
};

/** Every threshold carries its value; a single sample is a dot. */
export const ThresholdsAndSinglePoint: Story = {
  render: () => (
    <div className="w-full max-w-[720px] rounded-lg border border-border bg-card p-2">
      <MultiSeriesChart
        series={[
          {
            ...(makeSeries({ count: 1 })[0] ?? { id: "s", label: "s", points: [] }),
            color: "hsl(var(--chart-1))",
          },
          {
            id: "once",
            label: "one sample",
            color: "hsl(var(--chart-2))",
            points: [{ x: FROM + 12 * HOUR, y: 95 }],
          },
        ]}
        from={FROM}
        to={TO}
        height={240}
        yMin={0}
        lines={[
          { value: 70, color: "hsl(var(--warning))", labelColor: "hsl(var(--status-degraded-text))" },
          {
            value: 90,
            label: "Limit 90 ms",
            color: "hsl(var(--destructive))",
            labelColor: "hsl(var(--status-down-text))",
          },
        ]}
        formatY={(v) => formatMetricUnitValue({ value: v, unit: "ms" })}
      />
    </div>
  ),
};
