import { describe, expect, it } from "bun:test";
import { toDashboardExport } from "@checkstack/dashboards-common";
import { parseDashboardImport } from "./import";

describe("parseDashboardImport", () => {
  it("round-trips an export", () => {
    const doc = toDashboardExport({
      dashboard: {
        title: "API",
        description: null,
        tags: ["prod"],
        panels: [
          {
            id: "p1",
            type: "dashboards.text",
            title: "Notes",
            gridPos: { x: 0, y: 0, w: 8, h: 4 },
            queries: [],
            options: { markdown: "hi" },
          },
        ],
        settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
      },
    });
    const result = parseDashboardImport(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.panels[0]?.title).toBe("Notes");
  });

  it("rejects invalid JSON", () => {
    expect(parseDashboardImport("{nope")).toEqual({ ok: false, error: "Not valid JSON." });
  });

  it("rejects a document that is not a dashboard export", () => {
    const result = parseDashboardImport(JSON.stringify({ schemaVersion: 2 }));
    expect(result.ok).toBe(false);
  });
});
