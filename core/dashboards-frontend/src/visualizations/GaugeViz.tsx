import React, { useMemo } from "react";
import { Gauge } from "lucide-react";
import {
  collectSeries,
  reduceSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { formatValue } from "../lib/format";
import {
  THRESHOLD_CSS,
  pickThresholdColor,
  type Thresholds,
} from "../lib/thresholds";
import { GaugeOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";

const SWEEP = 240; // degrees
const START = 150; // degrees, measured clockwise from +x (SVG space)

function polar({ cx, cy, r, deg }: { cx: number; cy: number; r: number; deg: number }) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath({
  cx,
  cy,
  r,
  from,
  to,
}: {
  cx: number;
  cy: number;
  r: number;
  from: number;
  to: number;
}): string {
  const a = polar({ cx, cy, r, deg: START + from * SWEEP });
  const b = polar({ cx, cy, r, deg: START + to * SWEEP });
  const large = (to - from) * SWEEP > 180 ? 1 : 0;
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`;
}

/** Fractions [0..1] where each threshold band starts, with its color. */
function thresholdBands({
  thresholds,
  min,
  max,
}: {
  thresholds: Thresholds;
  min: number;
  max: number;
}): Array<{ from: number; to: number; color: string }> {
  if (thresholds.mode === "none" || max <= min) return [];
  const frac = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const steps = thresholds.steps.toSorted((a, b) => a.value - b.value);
  const bands: Array<{ from: number; to: number; color: string }> = [];
  let start = 0;
  let color = THRESHOLD_CSS[thresholds.base];
  for (const step of steps) {
    const at = frac(step.value);
    if (at > start) bands.push({ from: start, to: at, color });
    start = Math.max(start, at);
    color = THRESHOLD_CSS[step.color];
  }
  if (start < 1) bands.push({ from: start, to: 1, color });
  return bands;
}

const SingleGauge: React.FC<{
  label?: string;
  value: number | null;
  text: string;
  size: number;
  min: number;
  max: number;
  thresholds: Thresholds;
}> = ({ label, value, text, size, min, max, thresholds }) => {
  const stroke = Math.max(6, size * 0.09);
  const r = size / 2 - stroke;
  const cx = size / 2;
  const cy = size / 2;
  const fraction =
    value === null || max <= min ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));
  const tone = pickThresholdColor({ value, thresholds });
  const color = tone ? THRESHOLD_CSS[tone] : "hsl(var(--primary))";
  const bands = thresholdBands({ thresholds, min, max });
  // Height of a 240° arc: top of circle to the arc ends below the center.
  const height = size / 2 + r * Math.sin((30 * Math.PI) / 180) + stroke;

  return (
    <div className="flex min-w-0 flex-col items-center">
      <svg width={size} height={height} viewBox={`0 0 ${size} ${height}`} role="img" aria-label={`${label ?? "Value"}: ${text}`}>
        <path
          d={arcPath({ cx, cy, r, from: 0, to: 1 })}
          fill="none"
          stroke="hsl(var(--surface-inset))"
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        {bands.map((b) => (
          <path
            key={`${b.from}-${b.to}`}
            d={arcPath({ cx, cy, r: r + stroke * 0.85, from: b.from, to: b.to })}
            fill="none"
            stroke={b.color}
            strokeOpacity={0.55}
            strokeWidth={Math.max(2, stroke * 0.22)}
          />
        ))}
        {fraction > 0.001 && (
          <path
            d={arcPath({ cx, cy, r, from: 0, to: fraction })}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
          />
        )}
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-foreground font-semibold tabular-nums"
          style={{ fontSize: Math.max(12, size * 0.17) }}
        >
          {text}
        </text>
      </svg>
      {label && (
        <span className="-mt-1 max-w-full truncate text-xs text-muted-foreground">{label}</span>
      )}
    </div>
  );
};

/** Radial gauge(s) with threshold bands around the arc. */
export const GaugeViz: React.FC<VisualizationProps> = ({ frames, options: raw, width, height }) => {
  const options = parseOptions({ schema: GaugeOptionsSchema, options: raw });
  const series = useMemo(() => collectSeries({ frames }), [frames]);
  if (series.length === 0) {
    return <PanelMessage icon={<Gauge className="h-6 w-6" />} title="No data" />;
  }
  const shown = series.slice(0, 8);
  const perRow = Math.max(1, Math.min(shown.length, Math.floor(width / 120)));
  const rows = Math.ceil(shown.length / perRow);
  const labelSpace = shown.length > 1 ? 18 : 0;
  const size = Math.max(
    60,
    Math.min(width / perRow - 8, ((height / rows - labelSpace) * 2) / 1.6, 320),
  );

  return (
    <div className="flex h-full w-full flex-wrap items-center justify-center gap-x-2">
      {shown.map((s) => {
        const value = reduceSeries({ points: s.points, reducer: options.reducer });
        const unit = options.unit === "none" ? s.unit : options.unit;
        return (
          <SingleGauge
            key={s.id}
            label={shown.length > 1 ? s.name : undefined}
            value={value}
            text={formatValue({ value, unit, decimals: options.decimals })}
            size={size}
            min={options.min}
            max={options.max}
            thresholds={options.thresholds}
          />
        );
      })}
    </div>
  );
};
