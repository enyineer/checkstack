import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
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
});
