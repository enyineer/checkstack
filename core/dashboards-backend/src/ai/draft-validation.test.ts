import { describe, expect, it } from "bun:test";
import type { Panel } from "@checkstack/dashboards-common";
import { renderLayoutPreview, validateDashboardDraft } from "./draft-validation";
import { metricPanel, testRegistry } from "./test-fixtures";

const validate = ({
  panels,
  dashboardSystemId = "sys-1",
}: {
  panels: Panel[];
  dashboardSystemId?: string | null;
}) => validateDashboardDraft({ panels, dashboardSystemId, registry: testRegistry() });

const paths = (issues: Array<{ path: string }>) => issues.map((i) => i.path);

describe("validateDashboardDraft", () => {
  it("accepts a valid layout", () => {
    const result = validate({
      panels: [
        { id: "s", type: "dashboards.section", title: "Load", gridPos: { x: 0, y: 0, w: 24, h: 2 }, queries: [], options: {} },
        metricPanel({ id: "a", gridPos: { x: 0, y: 2, w: 12, h: 8 } }),
        metricPanel({ id: "b", gridPos: { x: 12, y: 2, w: 12, h: 8 } }),
      ],
    });
    expect(result).toEqual({ errors: [], warnings: [] });
  });

  it("rejects overlapping and out-of-grid panels", () => {
    const { errors } = validate({
      panels: [
        metricPanel({ id: "a", gridPos: { x: 0, y: 0, w: 12, h: 8 } }),
        metricPanel({ id: "b", gridPos: { x: 6, y: 4, w: 12, h: 8 } }),
        metricPanel({ id: "c", gridPos: { x: 20, y: 20, w: 8, h: 8 } }),
      ],
    });
    expect(paths(errors)).toEqual(["panels[2].gridPos", "panels[1].gridPos"]);
    expect(errors[1].message).toContain('overlaps panel "a"');
  });

  it("rejects unknown panel types and data sources with the valid choices", () => {
    const panel = metricPanel({ id: "a" });
    const { errors } = validate({
      panels: [
        { ...panel, type: "dashboards.piechart" },
        { ...metricPanel({ id: "b", gridPos: { x: 12, y: 0, w: 12, h: 8 } }), queries: [{ ...panel.queries[0], dataSourceId: "prometheus.query" }] },
      ],
    });
    expect(paths(errors)).toEqual(["panels[0].type", "panels[1].queries[0].dataSourceId"]);
    expect(errors[0].message).toContain("dashboards.timeseries");
    expect(errors[1].message).toContain("metricstream.metric");
  });

  it("rejects empty required query fields and bad option values", () => {
    const { errors } = validate({
      panels: [{ ...metricPanel({ id: "a", query: { streamId: "s1" } }), options: { style: "pie" } }],
    });
    expect(paths(errors)).toEqual(["panels[0].options.style", "panels[0].queries[0].query"]);
    // One message per query, with the fill guide's tool names rendered.
    expect(errors[1].message).toContain('needs "metricName"');
    expect(errors[1].message).toContain("metricstream_listStreamsForSystem");
    expect(errors[1].message).not.toContain("{{tool:");
  });

  it("requires a system per query on a global dashboard", () => {
    const { errors } = validate({ panels: [metricPanel({ id: "a" })], dashboardSystemId: null });
    expect(paths(errors)).toEqual(["panels[0].queries[0].systemId"]);
  });

  it("validates widget panels", () => {
    const widget = (widgetId: string, y: number): Panel => ({
      id: `w${y}`,
      type: "dashboards.widget",
      title: "",
      gridPos: { x: 0, y, w: 24, h: 6 },
      queries: [],
      options: { widgetId },
    });
    const result = validate({
      panels: [widget("dashboard.system-health", 0), widget("", 6), widget("acme.unknown", 12)],
      dashboardSystemId: null,
    });
    expect(paths(result.errors)).toEqual(["panels[1].options.widgetId"]);
    expect(paths(result.warnings)).toEqual(["panels[2].options.widgetId"]);
  });

  it("warns about unreadable or empty panels and ignored fields", () => {
    const { errors, warnings } = validate({
      panels: [
        metricPanel({ id: "tiny", gridPos: { x: 0, y: 0, w: 2, h: 2 }, query: { streamId: "s1", metricName: "cpu", metric: "x" } }),
        { ...metricPanel({ id: "empty", gridPos: { x: 2, y: 0, w: 12, h: 8 } }), queries: [] },
      ],
    });
    expect(errors).toEqual([]);
    expect(paths(warnings)).toEqual([
      "panels[0].gridPos",
      "panels[0].queries[0].query.metric",
      "panels[1].queries",
    ]);
  });
});

describe("renderLayoutPreview", () => {
  it("draws each panel with its letter and lists them", () => {
    const preview = renderLayoutPreview({
      panels: [
        metricPanel({ id: "a", gridPos: { x: 0, y: 0, w: 12, h: 1 } }),
        metricPanel({ id: "b", gridPos: { x: 12, y: 0, w: 12, h: 2 } }),
      ],
    });
    const [grid, legend] = preview.split("\n\n");
    expect(grid.split("\n")).toEqual([
      "AAAAAAAAAAAABBBBBBBBBBBB",
      "............BBBBBBBBBBBB",
    ]);
    expect(legend).toContain("A = CPU [timeseries] 12x1 at (0,0)");
  });

  it("handles an empty dashboard", () => {
    expect(renderLayoutPreview({ panels: [] })).toBe("(no panels)");
  });
});
