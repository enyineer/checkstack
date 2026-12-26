import { describe, expect, it } from "bun:test";
import type { WallPanelSnapshot } from "@checkstack/dashboards-common";
import {
  indexSnapshots,
  parseDashboardWallPayload,
  substituteVisualization,
  wallHasFailures,
  wallTileContent,
  wallTilePlacement,
} from "./wall-view";

const frame = { kind: "timeseries" as const, series: [] };
const ok = { status: "ok" as const, frames: [frame], truncated: false };

function snapshot(
  queries: WallPanelSnapshot["queries"],
  widget?: WallPanelSnapshot["widget"],
): WallPanelSnapshot {
  return { panelId: "p", queries, ...(widget ? { widget } : {}) };
}

describe("wallHasFailures", () => {
  it("is about reads that failed, not about what was cut to fit", () => {
    const cut = snapshot([{ refId: "A", state: { ...ok, truncated: true } }]);
    const failed = snapshot([
      { refId: "A", state: ok },
      { refId: "B", state: { status: "error", message: "down" } },
    ]);
    expect(wallHasFailures({ snapshots: [cut] })).toBe(false);
    expect(wallHasFailures({ snapshots: [cut, failed] })).toBe(true);
  });
});

describe("wallTileContent", () => {
  it("shows a widget panel as not available on wall screens", () => {
    const content = wallTileContent({
      snapshot: snapshot([], { status: "unsupported", message: "Widgets load live." }),
      acceptsQueries: false,
    });
    expect(content).toEqual({
      kind: "message",
      title: "Not available on wall screens",
      description: "Widgets load live.",
    });
  });

  it("draws a widget with a reader from its frames and visualization", () => {
    const content = wallTileContent({
      snapshot: snapshot([], {
        status: "ok",
        visualization: "dashboards.status",
        title: "System health: 1 of 4 need attention",
        frames: [frame],
        truncated: false,
      }),
      acceptsQueries: false,
    });
    expect(content).toEqual({
      kind: "frames",
      frames: [frame],
      truncated: false,
      visualization: "dashboards.status",
      title: "System health: 1 of 4 need attention",
    });
  });

  it("labels a summary and swaps the log view for a time series", () => {
    const content = wallTileContent({
      snapshot: snapshot([
        { refId: "A", state: { ...ok, summary: "Summary: log volume." } },
      ]),
      acceptsQueries: true,
      accepts: ["logs"],
    });
    expect(content).toMatchObject({
      kind: "frames",
      summary: "Summary: log volume.",
      visualization: "dashboards.timeseries",
    });
  });

  it("shows the frames of a panel with data", () => {
    const content = wallTileContent({
      snapshot: snapshot([{ refId: "A", state: ok }]),
      acceptsQueries: true,
    });
    expect(content).toEqual({ kind: "frames", frames: [frame], truncated: false });
  });

  it("shows each reason as its own tile", () => {
    const reasons = [
      ["unsupported", "Not available on wall screens"],
      ["restricted", "No longer available to this link"],
      ["error", "Could not load this panel."],
      ["omitted", "Too much data for this screen"],
    ] as const;
    for (const [status, title] of reasons) {
      const content = wallTileContent({
        snapshot: snapshot([{ refId: "A", state: { status, message: "why" } }]),
        acceptsQueries: true,
      });
      expect(content).toEqual({ kind: "message", title, description: "why" });
    }
  });

  it("keeps the data of a panel where only one query is unavailable", () => {
    const content = wallTileContent({
      snapshot: snapshot([
        { refId: "A", state: ok },
        { refId: "B", state: { status: "unsupported", message: "no reader" } },
      ]),
      acceptsQueries: true,
    });
    expect(content.kind).toBe("frames");
    if (content.kind === "frames") {
      expect(content.frames).toHaveLength(1);
      expect(content.notice).toBe("Shows 1 of 2 queries.");
    }
  });

  it("renders a panel that takes no queries without frames", () => {
    expect(
      wallTileContent({ snapshot: undefined, acceptsQueries: false }),
    ).toEqual({ kind: "frames", frames: [], truncated: false });
  });

  it("reports a query panel without a snapshot as having no queries", () => {
    expect(wallTileContent({ snapshot: undefined, acceptsQueries: true })).toEqual({
      kind: "message",
      title: "No queries yet",
    });
  });

  it("carries the truncated flag", () => {
    const content = wallTileContent({
      snapshot: snapshot([{ refId: "A", state: { ...ok, truncated: true } }]),
      acceptsQueries: true,
    });
    expect(content).toMatchObject({ kind: "frames", truncated: true });
  });
});

describe("parseDashboardWallPayload", () => {
  it("rejects a payload of another shape", () => {
    expect(parseDashboardWallPayload({ payload: { systems: [] } })).toBeUndefined();
  });

  it("accepts a dashboard payload", () => {
    const parsed = parseDashboardWallPayload({
      payload: {
        dashboard: {
          id: "d",
          title: "Ops",
          description: null,
          panels: [],
          timeRange: { from: "now-6h", to: "now" },
        },
        window: { from: "2026-01-01T00:00:00.000Z", to: "2026-01-01T06:00:00.000Z" },
        snapshots: [],
        truncated: false,
      },
    });
    expect(parsed?.dashboard.title).toBe("Ops");
  });
});

describe("layout helpers", () => {
  it("indexes snapshots by panel id", () => {
    const map = indexSnapshots({ snapshots: [snapshot([])] });
    expect(map.get("p")?.panelId).toBe("p");
  });

  it("places a panel on the 24-column grid", () => {
    expect(
      wallTilePlacement({ panel: { gridPos: { x: 4, y: 2, w: 6, h: 3 } } }),
    ).toEqual({ gridColumn: "5 / span 6", gridRow: "3 / span 3" });
  });
});

describe("substituteVisualization", () => {
  const table = { kind: "table" as const, columns: [], rows: [] };

  it("keeps the panel's visualization when it draws the frames", () => {
    expect(
      substituteVisualization({ accepts: ["timeseries"], frames: [frame] }),
    ).toBeUndefined();
  });

  it("falls back to the built-in for the frame kind", () => {
    expect(
      substituteVisualization({ accepts: ["logs"], frames: [frame] }),
    ).toBe("dashboards.timeseries");
    expect(
      substituteVisualization({ accepts: ["timeseries"], frames: [table] }),
    ).toBe("dashboards.table");
  });

  it("leaves mixed or empty frames alone", () => {
    expect(
      substituteVisualization({ accepts: ["logs"], frames: [frame, table] }),
    ).toBeUndefined();
    expect(substituteVisualization({ accepts: ["logs"], frames: [] })).toBeUndefined();
  });
});
