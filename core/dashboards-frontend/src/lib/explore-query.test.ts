import { describe, expect, it } from "bun:test";
import {
  isSavablePanel,
  panelSystemId,
  pickVisualization,
  saveBlocker,
  seedPanel,
  withDefaultSystem,
} from "./explore-query";

const logsSource = {
  id: "logstream.logs",
  label: "Logs",
  produces: ["logs", "timeseries"] as ("logs" | "timeseries")[],
  normalizeQuery: (query: Record<string, unknown>) => ({
    mode: "volume",
    ...query,
  }),
  defaultQuery: () => ({ mode: "volume", streamId: "" }),
};

const visualizations = [
  {
    id: "dashboards.text",
    accepts: [],
    acceptsQueries: false,
    defaultOptions: {},
    defaultSize: { w: 6, h: 3 },
    order: 0,
  },
  {
    id: "dashboards.timeseries",
    accepts: ["timeseries" as const],
    acceptsQueries: true,
    defaultOptions: { style: "line" },
    defaultSize: { w: 12, h: 8 },
    order: 1,
  },
  {
    id: "dashboards.logs",
    accepts: ["logs" as const],
    acceptsQueries: true,
    defaultOptions: {},
    defaultSize: { w: 12, h: 10 },
    order: 5,
  },
];

describe("pickVisualization", () => {
  it("opens log lines in the log list", () => {
    expect(
      pickVisualization({
        dataSource: logsSource,
        query: { mode: "events" },
        visualizations,
      })?.id,
    ).toBe("dashboards.logs");
  });

  it("otherwise picks the first query visualization the source feeds", () => {
    expect(
      pickVisualization({
        dataSource: logsSource,
        query: { mode: "volume" },
        visualizations,
      })?.id,
    ).toBe("dashboards.timeseries");
  });
});

describe("seedPanel", () => {
  it("normalizes the seeded query and binds the system", () => {
    const panel = seedPanel({
      seed: {
        dataSourceId: "logstream.logs",
        query: { streamId: "s1" },
        systemId: "sys",
      },
      dataSource: logsSource,
      visualizations,
    });
    expect(panel.type).toBe("dashboards.timeseries");
    expect(panel.options).toEqual({ style: "line" });
    expect(panel.queries).toEqual([
      {
        refId: "A",
        dataSourceId: "logstream.logs",
        query: { mode: "volume", streamId: "s1" },
        hidden: false,
        systemId: "sys",
      },
    ]);
  });

  it("starts from the default query when the seed has none", () => {
    const panel = seedPanel({
      seed: { dataSourceId: "logstream.logs", query: {} },
      dataSource: logsSource,
      visualizations,
    });
    expect(panel.queries[0]?.query).toEqual({ mode: "volume", streamId: "" });
    expect(isSavablePanel({ panel })).toBe(false);
  });
});

describe("saveBlocker", () => {
  const panelFor = (systemId?: string) =>
    seedPanel({
      seed: { dataSourceId: "logstream.logs", query: {}, systemId },
      dataSource: logsSource,
      visualizations,
    });

  it("says what to do before the chart can be saved", () => {
    expect(saveBlocker({ panel: panelFor(), systems: ["a"] })).toBe(
      "Pick a system to save this chart.",
    );
    expect(saveBlocker({ panel: panelFor(), systems: [] })).toBe(
      "Add a system first. A chart needs one.",
    );
    expect(saveBlocker({ panel: panelFor(), systems: undefined, loadFailed: true })).toBe(
      "Could not load the systems. Reload the page.",
    );
    expect(saveBlocker({ panel: panelFor("a"), systems: undefined })).toBeUndefined();
  });
});

describe("panelSystemId", () => {
  it("returns the single shared system, else undefined", () => {
    const base = seedPanel({
      seed: { dataSourceId: "logstream.logs", query: {}, systemId: "a" },
      dataSource: logsSource,
      visualizations,
    });
    expect(panelSystemId({ panel: base })).toBe("a");
    expect(isSavablePanel({ panel: base })).toBe(true);
    const [first] = base.queries;
    if (!first) throw new Error("seeded panel has no query");
    const mixed = {
      ...base,
      queries: [...base.queries, { ...first, refId: "B", systemId: "b" }],
    };
    expect(panelSystemId({ panel: mixed })).toBeUndefined();
  });
});

describe("withDefaultSystem", () => {
  const empty = seedPanel({
    seed: { dataSourceId: "logstream.logs", query: {} },
    dataSource: logsSource,
    visualizations,
  });

  it("gives a fresh explorer panel the first system", () => {
    const panel = withDefaultSystem({
      panel: empty,
      systemId: "sys-1",
      dataSource: logsSource,
    });
    expect(panel.queries[0]?.systemId).toBe("sys-1");
    expect(panel.queries[0]?.query).toEqual({ mode: "volume", streamId: "" });
  });

  it("never changes a panel that already names a system", () => {
    const named = seedPanel({
      seed: { dataSourceId: "logstream.logs", query: {}, systemId: "mine" },
      dataSource: logsSource,
      visualizations,
    });
    expect(
      withDefaultSystem({ panel: named, systemId: "sys-1", dataSource: logsSource }),
    ).toBe(named);
  });
});
