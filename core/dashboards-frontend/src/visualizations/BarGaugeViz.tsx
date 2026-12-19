import React, { useMemo } from "react";
import { BarChart3 } from "lucide-react";
import {
  collectSeries,
  reduceSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { usePerformance } from "@checkstack/ui";
import { formatValue } from "../lib/format";
import { seriesColor } from "../lib/palette";
import {
  THRESHOLD_CSS,
  THRESHOLD_TEXT_CSS,
  pickThresholdColor,
  segmentedBarFill,
} from "../lib/thresholds";
import { BarGaugeOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";

/**
 * Horizontal bars, one per series (reduced to one value) - great for
 * "top N" comparisons such as latency per check or errors per service.
 *
 * Display modes: "segmented" (stored as `gradient`) fills the bar with one flat
 * segment per threshold band it crosses; "basic" is one solid fill in the
 * value's threshold colour (or the series colour). No blended gradients.
 */
export const BarGaugeViz: React.FC<VisualizationProps> = ({ frames, options: raw, height }) => {
  const options = parseOptions({ schema: BarGaugeOptionsSchema, options: raw });
  const { isLowPower } = usePerformance();
  const items = useMemo(() => {
    const list = collectSeries({ frames }).map((s, i) => ({
      id: s.id,
      name: s.name,
      unit: s.unit,
      color: seriesColor(i),
      value: reduceSeries({ points: s.points, reducer: options.reducer }),
    }));
    if (options.sort === "none") return list;
    const dir = options.sort === "desc" ? -1 : 1;
    return list.toSorted((a, b) => dir * ((a.value ?? -Infinity) - (b.value ?? -Infinity)));
  }, [frames, options.reducer, options.sort]);

  if (items.length === 0) {
    return <PanelMessage icon={<BarChart3 className="h-6 w-6" />} title="No data" />;
  }

  const max = options.max ?? Math.max(...items.map((i) => i.value ?? 0), options.min + 1);
  const span = max - options.min || 1;
  const rowHeight = Math.max(22, Math.min(44, height / items.length));
  const segmented = options.displayMode === "gradient";

  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 overflow-auto">
      {items.map((item) => {
        const fraction = item.value === null ? 0 : Math.min(1, Math.max(0, (item.value - options.min) / span));
        const tone = pickThresholdColor({ value: item.value, thresholds: options.thresholds });
        const color = tone ? THRESHOLD_CSS[tone] : item.color;
        const unit = options.unit === "none" ? item.unit : options.unit;
        return (
          <div key={item.id} className="flex items-center gap-3" style={{ minHeight: rowHeight }}>
            <span className="w-1/4 min-w-16 max-w-48 truncate text-right text-xs text-muted-foreground">
              {item.name}
            </span>
            <div
              className="relative flex-1 overflow-hidden rounded bg-surface-inset"
              style={{ height: Math.max(8, rowHeight - 10) }}
            >
              {segmented ? (
                segmentedBarFill({
                  fraction,
                  thresholds: options.thresholds,
                  min: options.min,
                  max,
                  fallback: item.color,
                }).map((segment) => (
                  <div
                    key={segment.from}
                    className="absolute inset-y-0 border-r border-card last:border-r-0"
                    style={{
                      left: `${segment.from * 100}%`,
                      width: `${(segment.to - segment.from) * 100}%`,
                      background: segment.color,
                    }}
                  />
                ))
              ) : (
                <div
                  className={isLowPower ? "h-full" : "h-full transition-[width] duration-500 ease-out"}
                  style={{ width: `${fraction * 100}%`, background: color }}
                />
              )}
            </div>
            <span
              className="w-20 shrink-0 text-right font-mono text-sm font-semibold numeric"
              style={{ color: tone ? THRESHOLD_TEXT_CSS[tone] : undefined }}
            >
              {formatValue({ value: item.value, unit, decimals: options.decimals })}
            </span>
          </div>
        );
      })}
    </div>
  );
};
