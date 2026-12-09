import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { healthcheckCapabilities } from "./capabilities";
import {
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
} from "./dashboard-data-sources";

describe("healthcheck dashboard data sources", () => {
  it("healthMetricsDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: healthMetricsDataSourceSpec })).toEqual([]);
  });
  it("healthStatusDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: healthStatusDataSourceSpec })).toEqual([]);
  });
  it("healthMetricsDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(healthcheckCapabilities).map((c) => c.id);
    expect(healthMetricsDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of healthMetricsDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
  it("healthStatusDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(healthcheckCapabilities).map((c) => c.id);
    expect(healthStatusDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of healthStatusDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
});
