import {
  DashboardWallPayloadSchema,
  type DashboardWallPayload,
  type DataFrame,
  type DataFrameKind,
  type Panel,
  type WallPanelSnapshot,
} from "@checkstack/dashboards-common";
import { countLabel, loadErrorText } from "@checkstack/common";

/** PURE: parse the opaque wall payload; `undefined` when it is not a dashboard payload. */
export function parseDashboardWallPayload({
  payload,
}: {
  payload: unknown;
}): DashboardWallPayload | undefined {
  const parsed = DashboardWallPayloadSchema.safeParse(payload);
  return parsed.success ? parsed.data : undefined;
}

/** What one wall tile shows. */
export type WallTileContent =
  | {
      kind: "frames";
      frames: DataFrame[];
      truncated: boolean;
      notice?: string;
      /** Set when the frames are a summary of what the panel shows signed in. */
      summary?: string;
      /** Draw with this visualization instead of the panel's own. */
      visualization?: string;
      /** Tile title that replaces the panel's (a widget's live headline). */
      title?: string;
    }
  | { kind: "message"; title: string; description?: string };

/** The visualization a frame kind falls back to when the panel's cannot draw it. */
const FALLBACK_VISUALIZATION: Partial<Record<DataFrameKind, string>> = {
  timeseries: "dashboards.timeseries",
  table: "dashboards.table",
};

/**
 * PURE: the visualization to draw `frames` with when the panel's own cannot.
 * A log table (`dashboards.logs`) is served on a wall as a summary of counts,
 * which is a time series the log view cannot draw; the matching built-in
 * takes over. `undefined` keeps the panel's own visualization.
 */
export function substituteVisualization({
  accepts,
  frames,
}: {
  accepts: readonly DataFrameKind[];
  frames: readonly DataFrame[];
}): string | undefined {
  if (frames.length === 0 || accepts.length === 0) return undefined;
  if (frames.every((frame) => accepts.includes(frame.kind))) return undefined;
  const kinds = new Set(frames.map((frame) => frame.kind));
  if (kinds.size !== 1) return undefined;
  const [kind] = kinds;
  return kind ? FALLBACK_VISUALIZATION[kind] : undefined;
}

/** Tile title of each reason a query has no data on a wall screen. */
const MESSAGE_TITLES = {
  unsupported: "Not available on wall screens",
  restricted: "No longer available to this link",
  error: loadErrorText({ thing: "this panel" }),
  omitted: "Too much data for this screen",
} as const;

/**
 * PURE: decide what one panel shows from its snapshot.
 *
 * - A widget panel draws the frames its snapshot reader served with the
 *   built-in visualization the reader named; without a reader it is a clear
 *   tile saying why.
 * - A panel with data shows its frames; a query that failed next to one that
 *   worked is reported as a line under it, not as an empty tile.
 * - A panel whose queries all have no data shows the first reason as a clear
 *   tile instead of failing.
 * - A panel that takes no queries (text, dividers) renders with no frames.
 */
export function wallTileContent({
  snapshot,
  acceptsQueries,
  accepts = [],
}: {
  snapshot: WallPanelSnapshot | undefined;
  acceptsQueries: boolean;
  /** Frame kinds the panel's visualization draws (for the summary fallback). */
  accepts?: readonly DataFrameKind[];
}): WallTileContent {
  const widget = snapshot?.widget;
  if (widget?.status === "ok") {
    return {
      kind: "frames",
      frames: widget.frames,
      truncated: widget.truncated,
      visualization: widget.visualization,
      ...(widget.title ? { title: widget.title } : {}),
    };
  }
  if (widget) {
    return {
      kind: "message",
      title: MESSAGE_TITLES[widget.status],
      description: widget.message,
    };
  }
  if (!acceptsQueries) return { kind: "frames", frames: [], truncated: false };
  const states = snapshot?.queries.map((query) => query.state) ?? [];
  if (states.length === 0) {
    return { kind: "message", title: "No queries yet" };
  }
  const frames: DataFrame[] = [];
  let truncated = false;
  let summary: string | undefined;
  let firstProblem: Exclude<(typeof states)[number], { status: "ok" }> | undefined;
  let problems = 0;
  for (const state of states) {
    if (state.status === "ok") {
      frames.push(...state.frames);
      truncated ||= state.truncated;
      summary ??= state.summary;
    } else {
      problems += 1;
      firstProblem ??= state;
    }
  }
  if (frames.length === 0 && firstProblem) {
    return {
      kind: "message",
      title: MESSAGE_TITLES[firstProblem.status],
      description: firstProblem.message,
    };
  }
  const visualization = substituteVisualization({ accepts, frames });
  return {
    kind: "frames",
    frames,
    truncated,
    ...(summary ? { summary } : {}),
    ...(visualization ? { visualization } : {}),
    ...(problems > 0
      ? { notice: `Shows ${states.length - problems} of ${countLabel({ count: states.length, singular: "query", plural: "queries" })}.` }
      : {}),
  };
}

/** PURE: index the snapshots by panel id. */
export function indexSnapshots({
  snapshots,
}: {
  snapshots: readonly WallPanelSnapshot[];
}): ReadonlyMap<string, WallPanelSnapshot> {
  return new Map(snapshots.map((snapshot) => [snapshot.panelId, snapshot]));
}

/** PURE: CSS grid placement of a panel (24 columns, 1-based lines). */
export function wallTilePlacement({
  panel,
}: {
  panel: Pick<Panel, "gridPos">;
}): { gridColumn: string; gridRow: string } {
  const { x, y, w, h } = panel.gridPos;
  return {
    gridColumn: `${x + 1} / span ${w}`,
    gridRow: `${y + 1} / span ${h}`,
  };
}

/**
 * PURE: whether a panel could not be read (the header of the wall says so). What
 * was only cut to fit the screen says so under its own panel.
 */
export function wallHasFailures({
  snapshots,
}: {
  snapshots: readonly WallPanelSnapshot[];
}): boolean {
  return snapshots.some(
    ({ queries, widget }) =>
      widget?.status === "error" ||
      queries.some(({ state }) => state.status === "error" || state.status === "omitted"),
  );
}
