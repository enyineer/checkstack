import {
  DashboardWallPayloadSchema,
  type DashboardWallPayload,
  type DataFrame,
  type Panel,
  type WallPanelSnapshot,
} from "@checkstack/dashboards-common";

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
  | { kind: "frames"; frames: DataFrame[]; truncated: boolean; notice?: string }
  | { kind: "message"; title: string; description?: string };

/** Tile title of each reason a query has no data on a wall screen. */
const MESSAGE_TITLES = {
  unsupported: "Not available on wall screens",
  restricted: "No longer available to this link",
  error: "Could not load this panel",
  omitted: "Left out to keep the wall light",
} as const;

/**
 * PURE: decide what one panel shows from its snapshot.
 *
 * - A widget panel never runs on a wall (it fetches client-side).
 * - A panel with data shows its frames; a query that failed next to one that
 *   worked is reported as a small notice, not as an empty tile.
 * - A panel whose queries all have no data shows the first reason as a clear
 *   tile instead of failing.
 * - A panel that takes no queries (text, dividers) renders with no frames.
 */
export function wallTileContent({
  snapshot,
  acceptsQueries,
}: {
  snapshot: WallPanelSnapshot | undefined;
  acceptsQueries: boolean;
}): WallTileContent {
  if (snapshot?.widget) {
    return {
      kind: "message",
      title: MESSAGE_TITLES.unsupported,
      description: snapshot.widget.message,
    };
  }
  if (!acceptsQueries) return { kind: "frames", frames: [], truncated: false };
  const states = snapshot?.queries.map((query) => query.state) ?? [];
  if (states.length === 0) {
    return { kind: "message", title: "No queries yet" };
  }
  const frames: DataFrame[] = [];
  let truncated = false;
  let firstProblem: Exclude<(typeof states)[number], { status: "ok" }> | undefined;
  let problems = 0;
  for (const state of states) {
    if (state.status === "ok") {
      frames.push(...state.frames);
      truncated ||= state.truncated;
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
  return {
    kind: "frames",
    frames,
    truncated,
    ...(problems > 0
      ? { notice: `${problems} of ${states.length} queries not available on wall screens` }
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
