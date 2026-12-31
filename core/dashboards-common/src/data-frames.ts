/**
 * Normalized data model every data source emits and every visualization
 * consumes. Keeping this tiny and plugin-agnostic is what lets any data source
 * feed any visualization (the Grafana "data frame" idea, simplified).
 */

/**
 * Display unit of a numeric value. Known units get a smart formatter
 * (`ms` -> "1.2 s", `bytes` -> "3.4 MB"); any other string is appended as a
 * suffix.
 */
export type DashboardUnit =
  | "none"
  | "short"
  | "percent"
  | "ms"
  | "s"
  | "bytes"
  | "count"
  | "reqps"
  | (string & {});

export interface TimeSeriesPoint {
  /** Epoch milliseconds. */
  t: number;
  v: number | null;
}

export interface TimeSeries {
  /** Stable id within the frame (used for colors + legend toggles). */
  id: string;
  name: string;
  unit?: DashboardUnit;
  points: TimeSeriesPoint[];
  /**
   * The values of several points add up to a total, as failures or sent bytes
   * do. A chart that draws many points as one bar sums them then, and averages
   * everything else. Default: true for the unit `count`, otherwise false.
   */
  additive?: boolean;
  /**
   * Set on the "Other" series a data source adds when it has more series than a
   * chart can show: how many series it stands for. It is always computed from
   * all of them, so stacked totals stay right, and every visualization says how
   * many series are drawn on their own.
   */
  otherCount?: number;
  /** Set when `points` are merged from more points (see {@link mergePoints}). */
  merged?: MergedPoints;
}

/**
 * What a series knew before its points were merged for a small screen. Merged
 * points draw the right shape, but a total or a maximum taken from them would be
 * wrong, so both travel along.
 */
export interface MergedPoints {
  /** How many original points one point stands for: its value is their mean. */
  size: number;
  /** The original values add up (see {@link isAdditive}). */
  counts: boolean;
  /** Each calculation, made from the original points. */
  reduced: Record<Reducer, number | null>;
}

export interface TimeSeriesFrame {
  kind: "timeseries";
  series: TimeSeries[];
  /**
   * Set when the series do not cover all of the data: one sentence that every
   * visualization shows under its content.
   */
  notice?: string;
}

export type TableColumnType = "string" | "number" | "time" | "status";

export interface TableColumn {
  key: string;
  label: string;
  type: TableColumnType;
  unit?: DashboardUnit;
  /**
   * For a `status` column: the key of the row's cell with the word to show
   * next to the status sign, when the thing has words of its own ("SLO
   * missed"). Without it the sign says the general word ("Degraded").
   */
  labelKey?: string;
}

export type TableCell = string | number | null;

export interface TableFrame {
  kind: "table";
  columns: TableColumn[];
  rows: Array<Record<string, TableCell>>;
  /**
   * Set when the frame does not cover all of the data: one sentence that every
   * visualization shows under its content.
   */
  notice?: string;
}

export type LogLevel =
  | "trace"
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "fatal"
  | "unknown";

export interface LogEntry {
  id: string;
  /** Epoch milliseconds. */
  ts: number;
  level: LogLevel;
  message: string;
  attributes?: Record<string, string>;
  /** How many attributes were left out of `attributes`. */
  omittedAttributes?: number;
  traceId?: string;
}

export interface LogsFrame {
  kind: "logs";
  entries: LogEntry[];
  /**
   * Set when the frame does not cover all of the data: one sentence that every
   * visualization shows under its content.
   */
  notice?: string;
}

export type DataFrame = TimeSeriesFrame | TableFrame | LogsFrame;
export type DataFrameKind = DataFrame["kind"];

/**
 * Health-ish status vocabulary for `status` table columns. Data sources map
 * their own states onto it so the status visualization can color uniformly.
 */
export type DashboardStatus =
  | "healthy"
  | "degraded"
  | "unhealthy"
  | "unknown"
  | "maintenance";

// =============================================================================
// REDUCERS + FRAME HELPERS (pure)
// =============================================================================

export type Reducer = "last" | "first" | "mean" | "min" | "max" | "sum" | "count";

export const REDUCERS: ReadonlyArray<{ id: Reducer; label: string }> = [
  { id: "last", label: "Last" },
  { id: "first", label: "First" },
  { id: "mean", label: "Mean" },
  { id: "min", label: "Min" },
  { id: "max", label: "Max" },
  { id: "sum", label: "Total" },
  { id: "count", label: "Count" },
];

/**
 * Reduce a series to one number: its non-null values, or the results made before
 * its points were merged. Null when there is no value.
 */
export function reduceSeries({
  series,
  reducer,
}: {
  series: Pick<TimeSeries, "points" | "merged">;
  reducer: Reducer;
}): number | null {
  return series.merged === undefined
    ? reducePoints({ points: series.points, reducer })
    : series.merged.reduced[reducer];
}

function reducePoints({
  points,
  reducer,
}: {
  points: readonly TimeSeriesPoint[];
  reducer: Reducer;
}): number | null {
  const values: number[] = [];
  for (const p of points) {
    if (p.v !== null && Number.isFinite(p.v)) values.push(p.v);
  }
  if (reducer === "count") return values.length;
  if (values.length === 0) return null;
  switch (reducer) {
    case "last": {
      return values.at(-1) ?? null;
    }
    case "first": {
      return values[0];
    }
    case "min": {
      return Math.min(...values);
    }
    case "max": {
      return Math.max(...values);
    }
    case "sum": {
      return values.reduce((a, b) => a + b, 0);
    }
    case "mean": {
      return values.reduce((a, b) => a + b, 0) / values.length;
    }
  }
}

/**
 * Whether the values of a series add up to a total. The data source knows: whole
 * numbers alone say nothing, a success rate of 100 is one as well.
 */
export function isAdditive({
  series,
}: {
  series: Pick<TimeSeries, "additive" | "unit">;
}): boolean {
  return series.additive ?? series.unit === "count";
}

/**
 * Draw a series with at most `max` points: each new point is the mean of `size`
 * neighbors. Counts treat a missing value as 0, so `value * size`, summed, is
 * still the exact total. Totals, maxima and the like are kept in `merged`. A
 * series that is short enough comes back unchanged.
 */
export function mergePoints({
  series,
  max,
}: {
  series: TimeSeries;
  max: number;
}): TimeSeries {
  const { points } = series;
  if (points.length <= max || series.merged !== undefined) return series;
  const size = Math.ceil(points.length / Math.max(1, max));
  const counts = isAdditive({ series });
  const merged: TimeSeriesPoint[] = [];
  // Groups end at the newest point, so the last one is always complete.
  for (let end = points.length; end > 0; end -= size) {
    const group = points.slice(Math.max(0, end - size), end);
    const values = group.flatMap((p) => (p.v === null ? [] : [p.v]));
    const sum = values.reduce((a, b) => a + b, 0);
    merged.push({
      t: (group[0].t + (group.at(-1) ?? group[0]).t) / 2,
      v: values.length === 0 ? null : sum / (counts ? size : values.length),
    });
  }
  const reduced = (reducer: Reducer) => reducePoints({ points, reducer });
  return {
    ...series,
    points: merged.toReversed(),
    merged: {
      size,
      counts,
      reduced: {
        last: reduced("last"),
        first: reduced("first"),
        mean: reduced("mean"),
        min: reduced("min"),
        max: reduced("max"),
        sum: reduced("sum"),
        count: reduced("count"),
      },
    },
  };
}

/** All time series of a list of frames, flattened in order. */
export function collectSeries({ frames }: { frames: DataFrame[] }): TimeSeries[] {
  return frames.flatMap((f) => (f.kind === "timeseries" ? f.series : []));
}

/**
 * Turn frames into one table: table frames are concatenated (columns merged
 * by key), time series become one row per series with its reduced value.
 */
export function framesToTable({
  frames,
  reducer = "last",
}: {
  frames: DataFrame[];
  reducer?: Reducer;
}): TableFrame {
  const columns: TableColumn[] = [];
  const seen = new Set<string>();
  const addColumn = (c: TableColumn) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    columns.push(c);
  };
  const rows: TableFrame["rows"] = [];

  for (const frame of frames) {
    if (frame.kind === "table") {
      for (const c of frame.columns) addColumn(c);
      rows.push(...frame.rows);
    } else if (frame.kind === "timeseries") {
      addColumn({ key: "series", label: "Series", type: "string" });
      addColumn({
        key: "value",
        label: "Value",
        type: "number",
        unit: frame.series[0]?.unit,
      });
      for (const s of frame.series) {
        rows.push({
          series: s.name,
          value: reduceSeries({ series: s, reducer }),
        });
      }
    } else {
      addColumn({ key: "time", label: "Time", type: "time" });
      addColumn({ key: "level", label: "Level", type: "string" });
      addColumn({ key: "message", label: "Message", type: "string" });
      for (const e of frame.entries) {
        rows.push({ time: e.ts, level: e.level, message: e.message });
      }
    }
  }
  return { kind: "table", columns, rows };
}

/** Rename every series of a frame list (`legend` override), keeping ids. */
export function applyLegend({
  frames,
  legend,
}: {
  frames: DataFrame[];
  legend: string | undefined;
}): DataFrame[] {
  if (!legend) return frames;
  return frames.map((f) => {
    if (f.kind !== "timeseries") return f;
    return {
      ...f,
      series: f.series.map((s) => ({
        ...s,
        name: legend.replaceAll("{{name}}", s.name),
      })),
    };
  });
}

/** Map a raw state string onto the dashboard status vocabulary. */
export function toDashboardStatus(raw: string | null | undefined): DashboardStatus {
  switch ((raw ?? "").toLowerCase()) {
    case "healthy":
    case "ok":
    case "operational":
    case "up": {
      return "healthy";
    }
    case "degraded":
    case "warn":
    case "warning":
    case "at_risk": {
      return "degraded";
    }
    case "unhealthy":
    case "down":
    case "error":
    case "critical":
    case "breaching": {
      return "unhealthy";
    }
    case "maintenance": {
      return "maintenance";
    }
    default: {
      return "unknown";
    }
  }
}
