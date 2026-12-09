import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { tracestreamCapabilities } from "./capabilities";
import { tracesDataSourceSpec } from "./dashboard-data-source";

describe("tracestream dashboard data sources", () => {
  it("tracesDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: tracesDataSourceSpec })).toEqual([]);
  });
  it("tracesDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(tracestreamCapabilities).map((c) => c.id);
    expect(tracesDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of tracesDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
});
