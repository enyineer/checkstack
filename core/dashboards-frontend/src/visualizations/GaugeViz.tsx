import React, { useMemo } from "react";
import { Gauge } from "lucide-react";
import {
  reduceSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { formatValue } from "../lib/format";
import {
  THRESHOLD_CSS,
  pickThresholdColor,
  thresholdBands,
  type Thresholds,
} from "../lib/thresholds";
import { GaugeOptionsSchema, parseOptions } from "../lib/viz-options";
import { panelSeries } from "../lib/chart-data";
import { seriesDisplayNames, panelNote } from "../lib/series-names";
import { PanelMessage } from "../components/option-fields";
import { PanelNote } from "../components/PanelNote";
import { GAUGE_ASPECT, MAX_GAUGES, PANEL_NOTE_PX, gaugeGrid } from "../lib/content-height";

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

/** Large, but never wider than the inside of the arc: a cut value is wrong. */
export function gaugeFontSize({
  size,
  stroke,
  chars,
}: {
  size: number;
  stroke: number;
  chars: number;
}): number {
  const inside = size - 4 * stroke;
  return Math.max(9, Math.min(Math.max(12, size * 0.17), inside / (Math.max(1, chars) * 0.62)));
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
  // No thresholds: the focal value is ink (Porcelain charts never use a brand hue).
  const color = tone ? THRESHOLD_CSS[tone] : "hsl(var(--foreground))";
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
            stroke={THRESHOLD_CSS[b.color]}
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
          style={{ fontSize: gaugeFontSize({ size, stroke, chars: text.length }) }}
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
  const series = useMemo(() => panelSeries({ frames }), [frames]);
  if (series.length === 0) {
    return <PanelMessage icon={<Gauge className="h-6 w-6" />} title="No data" description="Nothing was recorded in this time range." />;
  }
  const names = seriesDisplayNames({ series });
  const shown = series.slice(0, MAX_GAUGES);
  const note = panelNote({ frames, drawn: shown.length });
  const room = height - (note === undefined ? 0 : PANEL_NOTE_PX);
  const { columns, rows } = gaugeGrid({ count: shown.length, width });
  const labelSpace = shown.length > 1 ? 18 : 0;
  const size = Math.max(
    60,
    Math.min(width / columns - 8, (room / rows - labelSpace) / GAUGE_ASPECT, 320),
  );

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex min-h-0 w-full flex-1 flex-wrap items-center justify-center gap-x-2">
        {shown.map((s) => {
          const value = reduceSeries({ series: s, reducer: options.reducer });
          const unit = options.unit === "none" ? s.unit : options.unit;
          return (
            <SingleGauge
              key={s.id}
              label={shown.length > 1 ? (names.get(s.id) ?? s.name) : undefined}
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
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};
