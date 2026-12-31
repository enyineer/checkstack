import { describe, expect, it } from "bun:test";
import { PanelListSchema, type Panel } from "@checkstack/dashboards-common";
import { buildTemplates, instantiateTemplate } from "./templates";

const panel = ({
  id,
  dataSourceId,
}: {
  id: string;
  dataSourceId: string;
}): Panel => ({
  id,
  type: "dashboards.stat",
  title: id,
  gridPos: { x: 0, y: 0, w: 4, h: 4 },
  queries: [{ refId: "A", dataSourceId, query: {}, hidden: false }],
  options: {},
});

const contributions = [
  { templateId: "overview", panels: [panel({ id: "a", dataSourceId: "demo.one" })] },
  { templateId: "overview", panels: [panel({ id: "b", dataSourceId: "demo.two" })] },
  { templateId: "elsewhere", panels: [panel({ id: "c", dataSourceId: "demo.one" })] },
];

describe("dashboard templates", () => {
  it("collects panels contributed to a template, and nothing for blank", () => {
    const templates = buildTemplates({ contributions });
    expect(templates.find((t) => t.id === "blank")?.panels).toEqual([]);
    const overview = templates.find((t) => t.id === "overview");
    expect(overview?.panels.map((p) => p.id)).toEqual(["a", "b"]);
    expect(PanelListSchema.safeParse(overview?.panels).success).toBe(true);
  });

  it("drops panels whose data source is not installed", () => {
    const overview = buildTemplates({ contributions }).find((t) => t.id === "overview");
    if (!overview) throw new Error("missing overview template");
    const panels = instantiateTemplate({
      template: overview,
      installedDataSourceIds: new Set(["demo.one"]),
    });
    expect(panels.map((p) => p.id)).toEqual(["a"]);
  });

  it("returns copies, not the contributed objects", () => {
    const overview = buildTemplates({ contributions }).find((t) => t.id === "overview");
    if (!overview) throw new Error("missing overview template");
    const [first] = instantiateTemplate({
      template: overview,
      installedDataSourceIds: new Set(["demo.one"]),
    });
    expect(first).not.toBe(overview.panels[0]);
  });
});
