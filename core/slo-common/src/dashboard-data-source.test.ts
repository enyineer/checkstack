import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { sloCapabilities } from "./capabilities";
import { sloObjectivesDataSourceSpec } from "./dashboard-data-source";

describe("slo dashboard data sources", () => {
  it("sloObjectivesDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: sloObjectivesDataSourceSpec })).toEqual([]);
  });
  it("sloObjectivesDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(sloCapabilities).map((c) => c.id);
    expect(sloObjectivesDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of sloObjectivesDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
});
