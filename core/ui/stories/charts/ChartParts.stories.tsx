import type { Meta, StoryObj } from "@storybook/react";
import React, { useId } from "react";
import {
  ChartNoData,
  OTHER_SERIES_STYLE,
  SeriesSwatch,
  ThresholdLabel,
  ThresholdLine,
  placeThresholdLabel,
  seriesStyle,
} from "../../src/components/charts";
import { SeriesFill, SeriesFillPattern } from "../../src/components/charts/SeriesSwatch";

/** The small shared pieces every chart is built from. */
const meta: Meta = {
  title: "Charts/Parts",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const styles = [
  ...Array.from({ length: 14 }, (_, index) => ({
    name: `Series ${index + 1}`,
    ...seriesStyle({ index }),
  })),
  { name: "Other", ...OTHER_SERIES_STYLE },
];

/** Every series as line key, as fill key and as slice. No two look alike. */
export const SeriesKeys: Story = {
  render: () => (
    <ul className="grid max-w-md gap-2 rounded-lg border border-border bg-card p-4 text-xs">
      {styles.map(({ name, color, dash }) => (
        <li key={name} className="flex items-center gap-3">
          <SeriesSwatch color={color} dash={dash} />
          <SeriesSwatch filled color={color} dash={dash} />
          <span className="h-3 w-24">
            <SeriesFill color={color} dash={dash} />
          </span>
          {name}
        </li>
      ))}
    </ul>
  ),
};

const Bar: React.FC<{ index: number }> = ({ index }) => {
  const id = useId();
  const { color, dash } = seriesStyle({ index });
  return (
    <svg width={48} height={96} aria-hidden="true">
      <defs>{dash !== undefined && <SeriesFillPattern id={id} color={color} dash={dash} />}</defs>
      <rect width={48} height={96} fill={dash === undefined ? color : `url(#${id})`} />
    </svg>
  );
};

/** A dash becomes a stripe pattern when the series is a fill. */
export const FillPatterns: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-4">
      {[0, 5, 7, 10, 11, 20].map((index) => (
        <figure key={index} className="space-y-1 text-center">
          <Bar index={index} />
          <figcaption className="text-xs text-muted-foreground">Series {index + 1}</figcaption>
        </figure>
      ))}
    </div>
  ),
};

/** The label leaves the right end when the data is there. */
export const ThresholdBesideTheData: Story = {
  render: () => {
    const plot = { left: 0, right: 320, top: 0, bottom: 120 };
    const line = [
      { cx: 0, cy: 100 },
      { cx: 200, cy: 90 },
      { cx: 250, cy: 40 },
      { cx: 320, cy: 60 },
    ];
    const color = "hsl(var(--status-degraded-text))";
    return (
      <div className="inline-block max-w-full overflow-hidden rounded-lg border border-border bg-card p-4">
        <svg width={320} height={120} role="img" aria-label="A line that crosses its limit">
          <ThresholdLine x1={0} x2={320} y={50} color="hsl(var(--warning))" />
          <polyline
            points={line.map((p) => `${p.cx},${p.cy}`).join(" ")}
            fill="none"
            stroke={seriesStyle({ index: 0 }).color}
            strokeWidth={2}
          />
          <ThresholdLabel
            label="Limit 80 ms"
            color={color}
            place={placeThresholdLabel({ text: "Limit 80 ms", lineY: 50, plot, lines: [line] })}
          />
        </svg>
      </div>
    );
  },
};

/** What a chart shows when there is nothing to draw: it keeps its height. */
export const NoData: Story = {
  render: () => (
    <div className="max-w-md rounded-lg border border-border bg-card p-4">
      <ChartNoData ariaLabel="Response time" height={120} />
    </div>
  ),
};
