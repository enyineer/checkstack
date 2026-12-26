import React from "react";
import { CHART_FONT_PX } from "./chart-axis";
import type { PlacedLabel } from "./threshold-label.logic";

/** The dashed line of a limit or target. Draw it under the data. */
export const ThresholdLine: React.FC<{
  x1: number;
  x2: number;
  y: number;
  /** A CSS color, `hsl(var(--x))`. */
  color: string;
}> = ({ x1, x2, y, color }) => (
  <line
    x1={x1}
    y1={y}
    x2={x2}
    y2={y}
    stroke={color}
    strokeWidth={1}
    strokeDasharray="4 4"
    strokeOpacity={0.8}
  />
);

/**
 * The name of a {@link ThresholdLine}. Draw it over the data: a halo in the card
 * color keeps it readable where a series still passes behind it.
 */
export const ThresholdLabel: React.FC<{
  label: string;
  place: PlacedLabel;
  color: string;
}> = ({ label, place, color }) => (
  <text
    data-threshold-label=""
    x={place.x}
    y={place.y}
    textAnchor={place.anchor}
    fontSize={CHART_FONT_PX}
    fill={color}
    stroke="hsl(var(--card))"
    strokeWidth={3}
    paintOrder="stroke"
    strokeLinejoin="round"
  >
    {label}
  </text>
);
