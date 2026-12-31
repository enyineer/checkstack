import { describe, expect, it } from "bun:test";
import { PanelSchema } from "@checkstack/dashboards-common";
import { buildWallDashboardPanels } from "./dashboards.ts";

/** Data sources that contribute a wall snapshot reader. */
const WALL_READER_DATA_SOURCES = new Set([
  "healthcheck.status",
  "healthcheck.metrics",
  "slo.objectives",
  "metricstream.metric",
]);

describe("buildWallDashboardPanels", () => {
  const panels = buildWallDashboardPanels({
    systemId: "sys-1",
    paymentsSystemId: "sys-2",
  });

  it("builds valid panels with unique ids that fit the 24-column grid", () => {
    for (const panel of panels) PanelSchema.parse(panel);
    expect(new Set(panels.map((panel) => panel.id)).size).toBe(panels.length);
    for (const { gridPos } of panels) {
      expect(gridPos.x + gridPos.w).toBeLessThanOrEqual(24);
    }
  });

  it("only queries data sources that have a wall snapshot reader", () => {
    for (const panel of panels) {
      for (const query of panel.queries) {
        expect(WALL_READER_DATA_SOURCES.has(query.dataSourceId)).toBe(true);
        expect(query.systemId).toBeDefined();
      }
    }
  });
});
