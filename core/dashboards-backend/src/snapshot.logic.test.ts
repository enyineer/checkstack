import { describe, expect, it } from "bun:test";
import {
  WALL_MAX_LOG_ENTRIES,
  WALL_MAX_POINTS_PER_SERIES,
  WALL_MAX_SERIES_PER_FRAME,
  WALL_MAX_TABLE_ROWS,
  WALL_MAX_TEXT_CHARS,
  reduceSeries,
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
  withTimeout,
} from "./snapshot.logic";

function points(count: number) {
  return Array.from({ length: count }, (_, t) => ({ t, v: t }));
}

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
    ).toHaveLength((WALL_MAX_POINTS_PER_SERIES + 50) / 2);
    expect(bounded.frames.map((frame) => frame.notice)).toEqual([
      "This screen shows 20 of 25 series.",
      "This screen shows 50 of 55 rows.",
      "This screen shows 50 of 55 lines.",
    ]);
    expect(table?.kind === "table" && table.rows).toHaveLength(WALL_MAX_TABLE_ROWS);
    expect(logs?.kind === "logs" && logs.entries).toHaveLength(WALL_MAX_LOG_ENTRIES);
  });

  // LATE-6: a day of a metric split by region has 1440 points per region.
  it("keeps the totals, the Other series and the source's own notice", () => {
    const minutes = Array.from({ length: 1440 }, (_, t) => ({
      t: t * 60_000,
      v: t === 700 ? 900 : t % 3,
    }));
    const total = minutes.reduce((sum, p) => sum + p.v, 0);
    const { frames, truncated } = boundFrames({
      frames: [
        {
          kind: "timeseries",
          notice: "Some series are missing.",
          series: [
            ...Array.from({ length: WALL_MAX_SERIES_PER_FRAME + 2 }, (_, i) => ({
              id: String(i),
              name: `region=${i}`,
              points: minutes,
            })),
            { id: "other", name: "Other (7)", points: minutes, otherCount: 7 },
          ],
        },
      ],
    });
    expect(truncated).toBe(true);
    const [frame] = frames;
    if (frame?.kind !== "timeseries") throw new Error("expected a time series");
    expect(frame.series).toHaveLength(WALL_MAX_SERIES_PER_FRAME);
    expect(frame.series.at(-1)?.otherCount).toBe(7);
    expect(frame.notice).toBe(
      "Some series are missing. This screen shows 20 of 23 series.",
    );
    for (const series of frame.series) {
      expect(series.points.length).toBeLessThanOrEqual(WALL_MAX_POINTS_PER_SERIES);
      expect(reduceSeries({ series, reducer: "sum" })).toBe(total);
      expect(reduceSeries({ series, reducer: "max" })).toBe(900);
      const drawn = series.points.reduce(
        (sum, p) => sum + (p.v ?? 0) * (series.merged?.size ?? 1),
        0,
      );
      expect(Math.round(drawn)).toBe(total);
    }
  });

  it("does not call merged points a cut", () => {
    const bounded = boundFrames({
      frames: [{ kind: "timeseries", series: [{ id: "a", name: "a", points: points(1440) }] }],
    });
    expect(bounded.truncated).toBe(false);
    expect(bounded.frames[0]?.notice).toBeUndefined();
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
