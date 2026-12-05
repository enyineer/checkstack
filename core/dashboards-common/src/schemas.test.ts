import { describe, expect, it } from "bun:test";
import {
  CreateDashboardInputSchema,
  DashboardExportSchema,
  PanelListSchema,
  PanelSchema,
  toDashboardExport,
} from "./schemas";

const panel = {
  id: "p1",
  type: "dashboards.timeseries",
  title: "Latency",
  gridPos: { x: 0, y: 0, w: 12, h: 8 },
};

describe("PanelSchema", () => {
  it("applies defaults", () => {
    const parsed = PanelSchema.parse(panel);
    expect(parsed.queries).toEqual([]);
    expect(parsed.options).toEqual({});
  });

  it("rejects out-of-grid positions", () => {
    expect(
      PanelSchema.safeParse({ ...panel, gridPos: { x: 0, y: 0, w: 25, h: 8 } })
        .success,
    ).toBe(false);
  });

  it("defaults query fields", () => {
    const parsed = PanelSchema.parse({
      ...panel,
      queries: [{ refId: "A", dataSourceId: "metricstream.metric" }],
    });
    expect(parsed.queries[0]).toEqual({
      refId: "A",
      dataSourceId: "metricstream.metric",
      query: {},
      hidden: false,
    });
  });
});

describe("PanelListSchema", () => {
  it("rejects duplicate panel ids", () => {
    expect(PanelListSchema.safeParse([panel, panel]).success).toBe(false);
    expect(PanelListSchema.safeParse([panel, { ...panel, id: "p2" }]).success).toBe(
      true,
    );
  });
});

describe("CreateDashboardInputSchema", () => {
  it("defaults settings to the last 6 hours, refresh off", () => {
    const parsed = CreateDashboardInputSchema.parse({ systemId: "s", title: "Ops" });
    expect(parsed.settings).toEqual({
      timeRange: { from: "now-6h", to: "now" },
      refreshSeconds: 0,
    });
    expect(parsed.panels).toEqual([]);
  });

  it("requires a title", () => {
    expect(CreateDashboardInputSchema.safeParse({ systemId: "s", title: " " }).success).toBe(
      false,
    );
  });
});

describe("toDashboardExport", () => {
  it("produces a document the export schema accepts", () => {
    const doc = toDashboardExport({
      dashboard: {
        title: "Ops",
        description: null,
        tags: ["prod"],
        panels: [PanelSchema.parse(panel)],
        settings: { timeRange: { from: "now-1h", to: "now" }, refreshSeconds: 30 },
      },
    });
    expect(doc.schemaVersion).toBe(1);
    expect(doc.description).toBeUndefined();
    expect(DashboardExportSchema.parse(doc)).toEqual(doc);
  });
});
