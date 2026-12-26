import { describe, expect, it } from "bun:test";
import { checkDataSourceSpec } from "@checkstack/dashboards-common";
import { logstreamCapabilities } from "./capabilities";
import { logsDataSourceSpec } from "./dashboard-data-source";

describe("logstream dashboard data sources", () => {
  it("logsDataSourceSpec has a consistent AI guide", () => {
    expect(checkDataSourceSpec({ spec: logsDataSourceSpec })).toEqual([]);
  });
  it("logsDataSourceSpec declares requiredCapabilities that exist in this plugin", () => {
    const ids = Object.values(logstreamCapabilities).map((c) => c.id);
    expect(logsDataSourceSpec.requiredCapabilities.length).toBeGreaterThan(0);
    for (const id of logsDataSourceSpec.requiredCapabilities) expect(ids).toContain(id);
  });
});
