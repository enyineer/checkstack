import { describe, expect, it } from "bun:test";
import { defineResource, defineCapabilities, testPluginMetadata } from "@checkstack/common";
import { computePublicAccessGaps } from "./public-access-gaps";
import { testRegistry } from "./ai/test-fixtures";

const dashboardsRules = defineResource({ plugin: { pluginId: "dashboards" }, id: "dashboard", label: "Dashboard", labelPlural: "Dashboards", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
const metricRules = defineResource({ plugin: { pluginId: "metricstream" }, id: "stream", label: "Stream", labelPlural: "Streams", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;

const capabilities = [
  ...Object.values(
    defineCapabilities({
      plugin: testPluginMetadata({ pluginId: "dashboards" }),
      capabilities: {
        viewPublished: {
          title: "View public dashboards",
          description: "Open public dashboards.",
          level: "view",
          rules: [dashboardsRules.read],
          publicSafe: true,
        },
      },
    }),
  ),
  ...Object.values(
    defineCapabilities({
      plugin: testPluginMetadata({ pluginId: "metricstream" }),
      capabilities: {
        view: {
          title: "View metric streams",
          description: "See metrics.",
          level: "view",
          rules: [metricRules.read],
        },
      },
    }),
  ),
];

describe("computePublicAccessGaps", () => {
  const registry = testRegistry();
  const run = (anonymousRules: string[], dataSourceIds = ["metricstream.metric"]) =>
    computePublicAccessGaps({
      dataSourceIds,
      getDataSource: (id) => registry.getDataSource(id),
      capabilities,
      anonymousRules,
    });

  it("names the capability a guest lacks for a data source, and for opening public dashboards", () => {
    const gaps = run([]);
    expect(gaps.map((g) => [g.source, g.missing.map((m) => m.capabilityId)])).toEqual([
      ["dashboards", ["dashboards.viewPublished"]],
      ["metricstream.metric", ["metricstream.view"]],
    ]);
    // Metric streams are not public-safe: it cannot simply be granted.
    expect(gaps[1].missing[0].publicSafe).toBe(false);
  });

  it("is clean when the Anonymous role holds what the sources need", () => {
    expect(
      run(["dashboards.dashboard.read", "metricstream.stream.read"]),
    ).toEqual([]);
  });

  it("skips unknown data source ids and dedupes repeats", () => {
    const gaps = run(
      ["dashboards.dashboard.read"],
      ["nope.nothing", "metricstream.metric", "metricstream.metric"],
    );
    expect(gaps.map((g) => g.source)).toEqual(["metricstream.metric"]);
  });

  it("a data source declaring no requirement never gaps", () => {
    const gaps = computePublicAccessGaps({
      dataSourceIds: ["x.y"],
      getDataSource: () => ({
        ...registry.getDataSource("metricstream.metric")!,
        dataSourceId: "x.y",
        requiredCapabilities: [],
      }),
      capabilities,
      anonymousRules: ["dashboards.dashboard.read"],
    });
    expect(gaps).toEqual([]);
  });
});
