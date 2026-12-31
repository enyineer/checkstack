import { z } from "zod";
import { TimeRangeSchema } from "@checkstack/common";
import { PanelSchema } from "./schemas";

/**
 * Dashboard wall links: the public-safe document a wall link to a dashboard
 * serves. The server reads the dashboard as the link's creator and resolves
 * every panel through a data source's SNAPSHOT READER (see
 * `dashboardSnapshotExtensionPoint` in dashboards-backend), so the anonymous
 * page never calls a data source's own RPC.
 */

/**
 * The wall-link view id the dashboards plugin contributes: qualified by the
 * plugin, as every contributed view id is. Wall links stored before view ids
 * were qualified carried `dashboard`; a data migration in triage rewrote them.
 */
export const DASHBOARD_WALL_VIEW = "dashboards.dashboard";

/**
 * The scope a dashboard wall link freezes: one dashboard. The triage wall-link
 * contract carries it as an open `{ kind, ...}` object; this plugin owns its
 * shape and validates it with this schema.
 */
export const DashboardWallScopeSchema = z.object({
  kind: z.literal("dashboard"),
  dashboardId: z.string().min(1).max(200),
});
export type DashboardWallScope = z.infer<typeof DashboardWallScopeSchema>;

/** Longest a snapshot may be reused from the shared cache. */
export const WALL_SNAPSHOT_TTL_MS = 30_000;
/** Most series one frame keeps (the rest is dropped, the panel says so). */
export const WALL_MAX_SERIES_PER_FRAME = 20;
/** Most points one series keeps (neighbors are merged, totals stay exact). */
export const WALL_MAX_POINTS_PER_SERIES = 300;
/** Most rows one table frame keeps. */
export const WALL_MAX_TABLE_ROWS = 50;
/** Most log entries one logs frame keeps. */
export const WALL_MAX_LOG_ENTRIES = 50;
/** Most characters of one log message / table text cell. */
export const WALL_MAX_TEXT_CHARS = 300;
/** Budget for all frames of one snapshot (JSON bytes); panels past it are dropped. */
export const WALL_MAX_SNAPSHOT_BYTES = 1_000_000;
/** Longest anyone may wait for one panel's reader before it is shown as an error. */
export const WALL_READER_TIMEOUT_MS = 8000;

const ReducedValueSchema = z.number().nullable();

const TimeSeriesFrameSchema = z.object({
  kind: z.literal("timeseries"),
  series: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: z.string().optional(),
      additive: z.boolean().optional(),
      points: z.array(z.object({ t: z.number(), v: z.number().nullable() })),
      otherCount: z.number().int().positive().optional(),
      merged: z
        .object({
          size: z.number().int().positive(),
          counts: z.boolean(),
          reduced: z.object({
            last: ReducedValueSchema,
            first: ReducedValueSchema,
            mean: ReducedValueSchema,
            min: ReducedValueSchema,
            max: ReducedValueSchema,
            sum: ReducedValueSchema,
            count: ReducedValueSchema,
          }),
        })
        .optional(),
    }),
  ),
  notice: z.string().optional(),
});

const TableFrameSchema = z.object({
  kind: z.literal("table"),
  columns: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      type: z.enum(["string", "number", "time", "status"]),
      unit: z.string().optional(),
      labelKey: z.string().optional(),
    }),
  ),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  notice: z.string().optional(),
});

const LogsFrameSchema = z.object({
  kind: z.literal("logs"),
  entries: z.array(
    z.object({
      id: z.string(),
      ts: z.number(),
      level: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "unknown"]),
      message: z.string(),
      attributes: z.record(z.string(), z.string()).optional(),
      omittedAttributes: z.number().int().positive().optional(),
      traceId: z.string().optional(),
    }),
  ),
  notice: z.string().optional(),
});

/** The wire form of a {@link import("./data-frames").DataFrame}. */
export const DataFrameSchema = z.discriminatedUnion("kind", [
  TimeSeriesFrameSchema,
  TableFrameSchema,
  LogsFrameSchema,
]);

/** Why a query has no data on a wall screen. */
export const WallQueryStateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    frames: z.array(DataFrameSchema),
    /** Series, rows or lines were cut to stay within the wall limits. */
    truncated: z.boolean().default(false),
    /**
     * Set when the frames are a SUMMARY of what the panel shows signed in
     * (counts, rates, top names), because the panel's real content (log lines,
     * trace ids) is never served to an anonymous screen. The tile labels it.
     */
    summary: z.string().optional(),
  }),
  /** The data source has no server-side snapshot reader. */
  z.object({ status: z.literal("unsupported"), message: z.string() }),
  /** The link's creator can no longer read what this query reads. */
  z.object({ status: z.literal("restricted"), message: z.string() }),
  /** The reader failed or timed out. */
  z.object({ status: z.literal("error"), message: z.string() }),
  /** Left out to keep the snapshot within its size budget. */
  z.object({ status: z.literal("omitted"), message: z.string() }),
]);
export type WallQueryState = z.infer<typeof WallQueryStateSchema>;

/**
 * What a widget panel (a home section placed on a dashboard) becomes on a
 * wall screen: a widget with a server-side snapshot reader is drawn from
 * frames by a built-in visualization; any other widget is a clear tile.
 */
export const WallWidgetStateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    /** The visualization that draws the frames (e.g. `dashboards.table`). */
    visualization: z.string(),
    /** Tile title; falls back to the panel's own. */
    title: z.string().optional(),
    frames: z.array(DataFrameSchema),
    truncated: z.boolean().default(false),
  }),
  /** No snapshot reader (the widget needs a browser, or has no data to show). */
  z.object({ status: z.literal("unsupported"), message: z.string() }),
  z.object({ status: z.literal("restricted"), message: z.string() }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);
export type WallWidgetState = z.infer<typeof WallWidgetStateSchema>;

export const WallPanelSnapshotSchema = z.object({
  panelId: z.string(),
  /** Set on widget panels (they carry no queries). */
  widget: WallWidgetStateSchema.optional(),
  /** One entry per visible query of a query panel, in panel order. */
  queries: z.array(z.object({ refId: z.string(), state: WallQueryStateSchema })),
});
export type WallPanelSnapshot = z.infer<typeof WallPanelSnapshotSchema>;

/**
 * What a dashboard wall link serves: the layout (queries stripped, so no
 * stream or system ids reach the anonymous page) and one snapshot per panel.
 */
export const DashboardWallPayloadSchema = z.object({
  dashboard: z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    /** Panels with `queries: []`: the layout and visualization options only. */
    panels: z.array(PanelSchema),
    timeRange: TimeRangeSchema,
  }),
  /** The window the snapshots cover (ISO). */
  window: z.object({ from: z.string(), to: z.string() }),
  snapshots: z.array(WallPanelSnapshotSchema),
  /** Some panels were cut or omitted to stay within the wall limits. */
  truncated: z.boolean(),
});
export type DashboardWallPayload = z.infer<typeof DashboardWallPayloadSchema>;
