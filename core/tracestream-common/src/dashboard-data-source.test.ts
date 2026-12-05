import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { tracesDataSourceSpec } from "./dashboard-data-source";

describe("tracestream dashboard data sources", () => {
  it("tracesDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: tracesDataSourceSpec })).toEqual([]);
  });
});
