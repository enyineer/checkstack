import React, { useMemo } from "react";
import { Hash } from "lucide-react";
import {
  collectSeries,
  reduceSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { Sparkline, cn, type Tone } from "@checkstack/ui";
import { formatValue } from "../lib/format";
import {
  THRESHOLD_CSS,
  THRESHOLD_ON_FILL_CSS,
  THRESHOLD_TEXT_CSS,
  pickThresholdColor,
  type ThresholdColor,
} from "../lib/thresholds";
import { StatOptionsSchema, parseOptions } from "../lib/viz-options";
import { seriesDisplayNames, panelNote } from "../lib/series-names";
import { PanelMessage } from "../components/option-fields";
import { PANEL_NOTE_PX, PanelNote } from "../components/PanelNote";

/** The most values one panel shows; the note under them counts the rest. */
const MAX_STATS = 12;
/** `gap-1` between the tiles. */
const TILE_GAP_PX = 4;

/** The sparkline's tone for a stored threshold color. */
const SPARKLINE_TONE: Record<ThresholdColor, Tone> = {
  ok: "success",
  warn: "warning",
  down: "danger",
  muted: "muted",
  info: "neutral",
  primary: "neutral",
};

/** Font size that keeps the value inside its box. */
function valueFontSize({
  width,
  height,
  chars,
}: {
  width: number;
  height: number;
  chars: number;
}): number {
  const byWidth = (width * 0.9) / Math.max(chars, 2) / 0.6;
  const byHeight = height * 0.5;
  return Math.max(14, Math.min(byWidth, byHeight, 96));
}

/**
 * Big-number panel: each series reduced to one value, colored by thresholds,
 * with an optional sparkline. Several series tile side by side.
 */
export const StatViz: React.FC<VisualizationProps> = ({
  frames,
  options: raw,
  width,
  height,
}) => {
  const options = parseOptions({ schema: StatOptionsSchema, options: raw });
  const series = useMemo(() => collectSeries({ frames }), [frames]);

  if (series.length === 0) {
    return <PanelMessage icon={<Hash className="h-6 w-6" />} title="No data" />;
  }

  const names = seriesDisplayNames({ series });
  const shown = series.slice(0, MAX_STATS);
  const note = panelNote({ frames, drawn: shown.length });
  const gridHeight = height - (note === undefined ? 0 : PANEL_NOTE_PX);
  const columns = Math.min(shown.length, Math.max(1, Math.floor(width / 140)));
  const rowsCount = Math.ceil(shown.length / columns);
  const cellW = (width - (columns - 1) * TILE_GAP_PX) / columns;
  const cellH = (gridHeight - (rowsCount - 1) * TILE_GAP_PX) / rowsCount;

  return (
    <div className="flex h-full w-full flex-col">
      <div
        className="grid min-h-0 w-full flex-1 gap-1"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rowsCount}, minmax(0, 1fr))`,
        }}
      >
        {shown.map((s) => {
          const value = reduceSeries({
            points: s.points,
            reducer: options.reducer,
          });
          const unit = options.unit === "none" ? s.unit : options.unit;
          const text = formatValue({ value, unit, decimals: options.decimals });
          const tone = pickThresholdColor({
            value,
            thresholds: options.thresholds,
          });
          // Background mode: a solid threshold fill with its matching on-fill
          // text colour. Value mode: the AA-safe text variant of the colour.
          const background = options.colorMode === "background" && tone;
          const onFill = tone ? THRESHOLD_ON_FILL_CSS[tone] : undefined;
          const showGraph =
            options.graphMode === "area" && s.points.length > 1 && cellH > 70;
          // The trend gets its own strip under the value, never drawn across it.
          const graphH = showGraph ? Math.min(48, Math.floor(cellH * 0.3)) : 0;
          const fontSize = valueFontSize({
            width: cellW,
            height: cellH - graphH - (shown.length > 1 ? 18 : 0),
            chars: text.length,
          });
          return (
            <div
              key={s.id}
              className="flex min-h-0 flex-col overflow-hidden rounded-md"
              style={
                background
                  ? { background: THRESHOLD_CSS[background], color: onFill }
                  : undefined
              }
            >
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
                {shown.length > 1 && (
                  <span
                    className={cn(
                      "z-10 max-w-full truncate px-2 text-xs",
                      background ? "opacity-90" : "text-muted-foreground",
                    )}
                  >
                    {names.get(s.id) ?? s.name}
                  </span>
                )}
                <span
                  className="z-10 font-mono font-semibold leading-none numeric tracking-tight"
                  style={{
                    fontSize,
                    color:
                      options.colorMode === "value" && tone
                        ? THRESHOLD_TEXT_CSS[tone]
                        : background
                          ? onFill
                          : undefined,
                  }}
                >
                  {text}
                </span>
              </div>
              {showGraph && (
                <div
                  className={cn(
                    "pointer-events-none shrink-0",
                    background
                      ? "opacity-90 [&_circle]:fill-current [&_polyline]:stroke-current"
                      : "opacity-70",
                  )}
                >
                  <Sparkline
                    values={s.points.map((p) => p.v)}
                    tone={sparklineTone(tone)}
                    width={Math.max(40, Math.floor(cellW))}
                    height={graphH}
                    ariaLabel={`${s.name} trend`}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};

/** The sparkline follows the value's threshold color (neutral when none). */
function sparklineTone(color: ThresholdColor | undefined): Tone {
  return color === undefined ? "neutral" : SPARKLINE_TONE[color];
}
