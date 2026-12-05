import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { logsDataSourceSpec } from "./dashboard-data-source";

describe("logstream dashboard data sources", () => {
  it("logsDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: logsDataSourceSpec })).toEqual([]);
  });
});
