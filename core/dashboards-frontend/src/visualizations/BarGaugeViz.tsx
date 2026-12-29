import React, { useMemo } from "react";
import { BarChart3 } from "lucide-react";
import {
  reduceSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { OTHER_SERIES_STYLE, usePerformance } from "@checkstack/ui";
import { formatValue } from "../lib/format";
import { seriesColor } from "../lib/palette";
import { panelSeries } from "../lib/chart-data";
import { seriesDisplayNames, panelNote } from "../lib/series-names";
import {
  THRESHOLD_CSS,
  THRESHOLD_TEXT_CSS,
  pickThresholdColor,
  segmentedBarFill,
} from "../lib/thresholds";
import { BarGaugeOptionsSchema, parseOptions } from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";
import { PanelNote } from "../components/PanelNote";
import { BAR_GAP_PX, PANEL_NOTE_PX } from "../lib/content-height";

const MIN_ROW_PX = 22;
const MAX_ROW_PX = 44;

/** The height of one row, so that all of them and their gaps fill `height`. */
export function barGaugeRowHeight({
  height,
  count,
}: {
  height: number;
  count: number;
}): number {
  const room = (height - (count - 1) * BAR_GAP_PX) / Math.max(1, count);
  return Math.max(MIN_ROW_PX, Math.min(MAX_ROW_PX, room));
}

/**
 * Horizontal bars, one per series (reduced to one value) - great for
 * "top N" comparisons such as latency per check or errors per service.
 *
 * Display modes: "segmented" (stored as `gradient`) fills the bar with one flat
 * segment per threshold band it crosses; "basic" is one solid fill in the
 * value's threshold color (or the series color). No blended gradients.
 */
export const BarGaugeViz: React.FC<VisualizationProps> = ({ frames, options: raw, height }) => {
  const options = parseOptions({ schema: BarGaugeOptionsSchema, options: raw });
  const { isLowPower } = usePerformance();
  const items = useMemo(() => {
    const series = panelSeries({ frames });
    const names = seriesDisplayNames({ series });
    const list = series.map((s, i) => ({
      id: s.id,
      name: names.get(s.id) ?? s.name,
      unit: s.unit,
      other: s.otherCount !== undefined,
      color: s.otherCount === undefined ? seriesColor(i) : OTHER_SERIES_STYLE.color,
      value: reduceSeries({ series: s, reducer: options.reducer }),
    }));
    if (options.sort === "none") return list;
    const dir = options.sort === "desc" ? -1 : 1;
    // "Other" is a collection, not a competitor: it stays last.
    return list.toSorted(
      (a, b) =>
        Number(a.other) - Number(b.other) ||
        dir * ((a.value ?? -Infinity) - (b.value ?? -Infinity)),
    );
  }, [frames, options.reducer, options.sort]);

  const note = useMemo(() => panelNote({ frames }), [frames]);

  if (items.length === 0) {
    return <PanelMessage icon={<BarChart3 className="h-6 w-6" />} title="No data" description="Nothing was recorded in this time range." />;
  }

  const max = options.max ?? Math.max(...items.map((i) => i.value ?? 0), options.min + 1);
  const span = max - options.min || 1;
  const room = height - (note === undefined ? 0 : PANEL_NOTE_PX);
  const rowHeight = barGaugeRowHeight({ height: room, count: items.length });
  const scrolls = items.length * (rowHeight + BAR_GAP_PX) - BAR_GAP_PX > room;
  const valueText = (item: (typeof items)[number]) =>
    formatValue({
      value: item.value,
      unit: options.unit === "none" ? item.unit : options.unit,
      decimals: options.decimals,
    });
  // One width for all values, so the bars end in one line and no value is cut.
  const valueWidth = `${Math.max(6, ...items.map((item) => valueText(item).length))}ch`;
  const segmented = options.displayMode === "gradient";

  return (
    <div className="flex h-full w-full flex-col">
      <div
        className="flex min-h-0 w-full flex-1 flex-col overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        // Reachable with the keyboard, so the arrow keys scroll it.
        {...(scrolls ? { tabIndex: 0, role: "region", "aria-label": "Values" } : {})}
      >
        {/* auto margins center the rows but, unlike `justify-center`, never push
            the first one out of reach when they do not all fit */}
        <div className="my-auto flex flex-col gap-1.5">
          {items.map((item) => {
            const fraction = item.value === null ? 0 : Math.min(1, Math.max(0, (item.value - options.min) / span));
            const tone = pickThresholdColor({ value: item.value, thresholds: options.thresholds });
            const color = tone ? THRESHOLD_CSS[tone] : item.color;
            return (
              <div key={item.id} className="flex shrink-0 items-center gap-3" style={{ height: rowHeight }}>
                <span className="w-1/4 min-w-16 max-w-48 truncate text-right text-xs text-muted-foreground" title={item.name}>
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
                  className="shrink-0 whitespace-nowrap text-right font-mono text-sm font-semibold numeric"
                  style={{ minWidth: valueWidth, color: tone ? THRESHOLD_TEXT_CSS[tone] : undefined }}
                >
                  {valueText(item)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};
