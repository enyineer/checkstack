import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { metricDataSourceSpec } from "./dashboard-data-source";

describe("metricstream dashboard data sources", () => {
  it("metricDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: metricDataSourceSpec })).toEqual([]);
  });
});
