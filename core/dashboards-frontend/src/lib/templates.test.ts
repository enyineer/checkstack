import { describe, expect, it } from "bun:test";
import { PanelListSchema } from "@checkstack/dashboards-common";
import { DASHBOARD_TEMPLATES, instantiateTemplate } from "./templates";

describe("dashboard templates", () => {
  it("every template is a valid panel list", () => {
    for (const template of DASHBOARD_TEMPLATES) {
      expect(PanelListSchema.safeParse(template.panels).success).toBe(true);
    }
  });

  it("drops panels whose data source is not installed", () => {
    const overview = DASHBOARD_TEMPLATES.find((t) => t.id === "overview");
    if (!overview) throw new Error("missing overview template");
    const panels = instantiateTemplate({
      template: overview,
      installedDataSourceIds: new Set(["healthcheck.metrics", "healthcheck.status"]),
    });
    expect(panels.some((p) => p.title === "SLO availability")).toBe(false);
    expect(panels.some((p) => p.title === "Latency")).toBe(true);
  });

  it("returns copies, not the template's own objects", () => {
    const overview = DASHBOARD_TEMPLATES.find((t) => t.id === "overview");
    if (!overview) throw new Error("missing overview template");
    const [first] = instantiateTemplate({
      template: overview,
      installedDataSourceIds: new Set(["healthcheck.status"]),
    });
    expect(first).toBeDefined();
    expect(first).not.toBe(overview.panels[0]);
  });
});
