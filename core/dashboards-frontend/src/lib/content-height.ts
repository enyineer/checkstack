import {
  collectSeries,
  type VisualizationContentProps,
} from "@checkstack/dashboards-common";
import { panelNote } from "./series-names";
import { StatOptionsSchema, parseOptions } from "./viz-options";

/**
 * How tall the panels with fixed proportions (a number, a gauge, bars) are when
 * panels stand in one column, and the arrangement their components share with
 * that calculation. Lists, tables and texts have a natural height instead
 * (`contentHeight: "auto"`), charts keep the height of their panel.
 */

/** Height of a `PanelNote`, for panels that lay out in px. */
export const PANEL_NOTE_PX = 18;
/** The label under a gauge, or above one of several numbers. */
const LABEL_PX = 18;
/** Room for "No data" with its icon and its line. */
export const EMPTY_PANEL_PX = 120;

/** The tallest a list, table or text gets when panels stand in one column. */
export const FIT_MAX_PX = 480;

/** The most values one stat panel shows; the note under them counts the rest. */
export const MAX_STATS = 12;
/** `gap-1` between the numbers. */
export const STAT_GAP_PX = 4;
const STAT_TILE_PX = 72;
const STAT_TILE_WITH_TREND_PX = 112;

/** The most gauges one panel shows; the note under them counts the rest. */
export const MAX_GAUGES = 8;
/** A gauge larger than this only takes room from the panels below it. */
const STACKED_GAUGE_PX = 180;
/** A 240 degree arc is this much lower than it is wide. */
export const GAUGE_ASPECT = 0.8;

export const BAR_GAP_PX = 6;
const BAR_ROW_PX = 32;

export function statGrid({ count, width }: { count: number; width: number }): {
  columns: number;
  rows: number;
} {
  const columns = Math.max(1, Math.min(count, Math.floor(width / 140)));
  return { columns, rows: Math.ceil(count / columns) };
}

export function gaugeGrid({ count, width }: { count: number; width: number }): {
  columns: number;
  rows: number;
} {
  const columns = Math.max(1, Math.min(count, Math.floor(width / 120)));
  return { columns, rows: Math.ceil(count / columns) };
}

function noteHeight({
  frames,
  drawn,
}: Pick<VisualizationContentProps, "frames"> & { drawn?: number }): number {
  return panelNote({ frames, drawn }) === undefined ? 0 : PANEL_NOTE_PX;
}

export function statContentHeight({
  frames,
  options,
  width,
}: VisualizationContentProps): number {
  const series = collectSeries({ frames });
  if (series.length === 0) return EMPTY_PANEL_PX;
  const count = Math.min(series.length, MAX_STATS);
  const { rows } = statGrid({ count, width });
  const { graphMode } = parseOptions({ schema: StatOptionsSchema, options });
  const trend = graphMode === "area" && series.some((s) => s.points.length > 1);
  const tile = trend ? STAT_TILE_WITH_TREND_PX : STAT_TILE_PX;
  return rows * tile + (rows - 1) * STAT_GAP_PX + noteHeight({ frames, drawn: count });
}

export function gaugeContentHeight({
  frames,
  width,
}: VisualizationContentProps): number {
  const total = collectSeries({ frames }).length;
  if (total === 0) return EMPTY_PANEL_PX;
  const count = Math.min(total, MAX_GAUGES);
  const { columns, rows } = gaugeGrid({ count, width });
  const size = Math.min(width / columns - 8, STACKED_GAUGE_PX);
  const label = count > 1 ? LABEL_PX : 0;
  return Math.ceil(
    rows * (size * GAUGE_ASPECT + label) + noteHeight({ frames, drawn: count }),
  );
}

export function barGaugeContentHeight({ frames }: VisualizationContentProps): number {
  const count = collectSeries({ frames }).length;
  if (count === 0) return EMPTY_PANEL_PX;
  return count * BAR_ROW_PX + (count - 1) * BAR_GAP_PX + noteHeight({ frames });
}
