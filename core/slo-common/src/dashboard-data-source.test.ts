import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { sloObjectivesDataSourceSpec } from "./dashboard-data-source";

describe("slo dashboard data sources", () => {
  it("sloObjectivesDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: sloObjectivesDataSourceSpec })).toEqual([]);
  });
});
