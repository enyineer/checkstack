import { z } from "zod";
import { PanelSchema, TimeRangeSchema } from "./schemas";

/**
 * Dashboard wall links: the public-safe document a wall link to a dashboard
 * serves. The server reads the dashboard as the link's creator and resolves
 * every panel through a data source's SNAPSHOT READER (see
 * `dashboardSnapshotExtensionPoint` in dashboards-backend), so the anonymous
 * page never calls a data source's own RPC.
 */

/** The wall-link view id the dashboards plugin contributes. */
export const DASHBOARD_WALL_VIEW = "dashboard";

/** Longest a snapshot may be reused from the shared cache. */
export const WALL_SNAPSHOT_TTL_MS = 30_000;
/** Most series one frame keeps (the rest is dropped, the panel is flagged). */
export const WALL_MAX_SERIES_PER_FRAME = 20;
/** Most points one series keeps (evenly thinned). */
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

const TimeSeriesFrameSchema = z.object({
  kind: z.literal("timeseries"),
  series: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: z.string().optional(),
      points: z.array(z.object({ t: z.number(), v: z.number().nullable() })),
    }),
  ),
});

const TableFrameSchema = z.object({
  kind: z.literal("table"),
  columns: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      type: z.enum(["string", "number", "time", "status"]),
      unit: z.string().optional(),
    }),
  ),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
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
      traceId: z.string().optional(),
    }),
  ),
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
    /** The frames were thinned or cut to stay within the wall limits. */
    truncated: z.boolean().default(false),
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

export const WallPanelSnapshotSchema = z.object({
  panelId: z.string(),
  /** Set on widget panels: widgets fetch client-side and never run on a wall. */
  widget: z
    .object({ status: z.literal("unsupported"), message: z.string() })
    .optional(),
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
