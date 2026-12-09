import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { metricstreamCapabilities } from "./capabilities";
import { metricDataSourceSpec } from "./dashboard-data-source";

describe("metricstream dashboard data sources", () => {
  it("metricDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: metricDataSourceSpec })).toEqual([]);
  });
  it("metricDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(metricstreamCapabilities).map((c) => c.id);
    expect(metricDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of metricDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
});
