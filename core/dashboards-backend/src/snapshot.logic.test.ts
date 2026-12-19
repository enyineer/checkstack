import { describe, expect, it } from "bun:test";
import {
  WALL_MAX_LOG_ENTRIES,
  WALL_MAX_POINTS_PER_SERIES,
  WALL_MAX_SERIES_PER_FRAME,
  WALL_MAX_TABLE_ROWS,
  WALL_MAX_TEXT_CHARS,
  type DataFrame,
  type Panel,
  type WallPanelSnapshot,
} from "@checkstack/dashboards-common";
import {
  boundFrames,
  fitSnapshotsToBudget,
  mapWithConcurrency,
  principalFingerprint,
  quantizeNow,
  snapshotCacheKey,
  stripPanelQueries,
  thinPoints,
  withTimeout,
} from "./snapshot.logic";

function points(count: number) {
  return Array.from({ length: count }, (_, t) => ({ t, v: t }));
}

describe("thinPoints", () => {
  it("keeps short lists and the first and last point of long ones", () => {
    expect(thinPoints({ points: [1, 2, 3], max: 5 })).toEqual([1, 2, 3]);
    const thinned = thinPoints({ points: points(1000), max: 10 });
    expect(thinned).toHaveLength(10);
    expect(thinned[0]?.t).toBe(0);
    expect(thinned.at(-1)?.t).toBe(999);
  });
});

describe("boundFrames", () => {
  it("caps series, points, rows and log entries and says so", () => {
    const frames: DataFrame[] = [
      {
        kind: "timeseries",
        series: Array.from({ length: WALL_MAX_SERIES_PER_FRAME + 5 }, (_, i) => ({
          id: String(i),
          name: "s",
          points: points(WALL_MAX_POINTS_PER_SERIES + 50),
        })),
      },
      {
        kind: "table",
        columns: [{ key: "a", label: "A", type: "string" }],
        rows: Array.from({ length: WALL_MAX_TABLE_ROWS + 5 }, () => ({ a: "x" })),
      },
      {
        kind: "logs",
        entries: Array.from({ length: WALL_MAX_LOG_ENTRIES + 5 }, (_, i) => ({
          id: String(i),
          ts: i,
          level: "info" as const,
          message: "m",
        })),
      },
    ];
    const bounded = boundFrames({ frames });
    expect(bounded.truncated).toBe(true);
    const [series, table, logs] = bounded.frames;
    expect(series?.kind === "timeseries" && series.series).toHaveLength(
      WALL_MAX_SERIES_PER_FRAME,
    );
    expect(
      series?.kind === "timeseries" && series.series[0]?.points,
    ).toHaveLength(WALL_MAX_POINTS_PER_SERIES);
    expect(table?.kind === "table" && table.rows).toHaveLength(WALL_MAX_TABLE_ROWS);
    expect(logs?.kind === "logs" && logs.entries).toHaveLength(WALL_MAX_LOG_ENTRIES);
  });

  it("is not truncated when everything fits", () => {
    const bounded = boundFrames({
      frames: [{ kind: "timeseries", series: [{ id: "a", name: "a", points: points(3) }] }],
    });
    expect(bounded.truncated).toBe(false);
  });

  it("clips long text and never serves log attributes", () => {
    const long = "x".repeat(WALL_MAX_TEXT_CHARS + 100);
    const bounded = boundFrames({
      frames: [
        {
          kind: "logs",
          entries: [
            {
              id: "1",
              ts: 1,
              level: "error",
              message: long,
              attributes: { secret: "token=abc" },
            },
          ],
        },
      ],
    });
    const frame = bounded.frames[0];
    expect(frame?.kind).toBe("logs");
    if (frame?.kind === "logs") {
      expect(frame.entries[0]?.message.length).toBeLessThanOrEqual(WALL_MAX_TEXT_CHARS);
      expect(frame.entries[0]?.attributes).toBeUndefined();
    }
  });
});

describe("fitSnapshotsToBudget", () => {
  const panels: Panel[] = [
    { id: "top", type: "t", title: "", gridPos: { x: 0, y: 0, w: 4, h: 2 }, queries: [], options: {} },
    { id: "bottom", type: "t", title: "", gridPos: { x: 0, y: 5, w: 4, h: 2 }, queries: [], options: {} },
  ];
  const okSnapshot = (panelId: string): WallPanelSnapshot => ({
    panelId,
    queries: [
      {
        refId: "A",
        state: {
          status: "ok",
          truncated: false,
          frames: [
            { kind: "timeseries", series: [{ id: "a", name: "a", points: points(50) }] },
          ],
        },
      },
    ],
  });

  it("keeps everything under budget", () => {
    const fitted = fitSnapshotsToBudget({
      snapshots: [okSnapshot("top"), okSnapshot("bottom")],
      panels,
      maxBytes: 1_000_000,
    });
    expect(fitted.truncated).toBe(false);
  });

  it("omits the lowest panels first once the budget is spent, keeping order", () => {
    const one = JSON.stringify(okSnapshot("top")).length;
    const fitted = fitSnapshotsToBudget({
      // Given in reverse reading order on purpose.
      snapshots: [okSnapshot("bottom"), okSnapshot("top")],
      panels,
      maxBytes: one + 10,
    });
    expect(fitted.truncated).toBe(true);
    expect(fitted.snapshots.map((s) => s.panelId)).toEqual(["bottom", "top"]);
    expect(fitted.snapshots[0]?.queries[0]?.state.status).toBe("omitted");
    expect(fitted.snapshots[1]?.queries[0]?.state.status).toBe("ok");
  });
});

describe("cache identity", () => {
  const base = {
    creatorId: "u1",
    fingerprint: "f",
    dataSourceId: "ds",
    systemId: "s1",
    query: { a: 1 },
    from: new Date(0),
    to: new Date(1000),
  };

  it("differs per creator, rules, data source, system, query and window", () => {
    const key = snapshotCacheKey(base);
    for (const change of [
      { creatorId: "u2" },
      { fingerprint: "g" },
      { dataSourceId: "other" },
      { systemId: "s2" },
      { query: { a: 2 } },
      { to: new Date(2000) },
    ]) {
      expect(snapshotCacheKey({ ...base, ...change })).not.toBe(key);
    }
  });

  it("is stable for the same inputs", () => {
    expect(snapshotCacheKey(base)).toBe(snapshotCacheKey({ ...base }));
  });

  it("fingerprints rules, teams and roles independent of order", () => {
    const a = principalFingerprint({ accessRules: ["b", "a"], teamIds: ["t"], roles: [] });
    expect(a).toBe(principalFingerprint({ accessRules: ["a", "b"], teamIds: ["t"], roles: [] }));
    expect(a).not.toBe(principalFingerprint({ accessRules: ["a"], teamIds: ["t"], roles: [] }));
    expect(a).not.toBe(principalFingerprint({ accessRules: ["a", "b"], teamIds: [], roles: [] }));
  });

  it("quantizes now to the window", () => {
    expect(quantizeNow({ now: new Date(65_000), windowMs: 30_000 }).getTime()).toBe(60_000);
  });
});

describe("helpers", () => {
  it("strips queries from a panel", () => {
    const stripped = stripPanelQueries({
      id: "p",
      type: "t",
      title: "",
      gridPos: { x: 0, y: 0, w: 1, h: 1 },
      queries: [{ refId: "A", dataSourceId: "ds", query: { streamId: "secret" }, hidden: false }],
      options: {},
    });
    expect(stripped.queries).toEqual([]);
  });

  it("maps with bounded concurrency, keeping order", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapWithConcurrency({
      items: [1, 2, 3, 4, 5, 6],
      limit: 2,
      fn: async (n) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        inFlight -= 1;
        return n * 2;
      },
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("times out a slow promise", async () => {
    await expect(
      withTimeout({
        promise: new Promise(() => {}),
        ms: 5,
        message: "too slow",
      }),
    ).rejects.toThrow("too slow");
  });
});
