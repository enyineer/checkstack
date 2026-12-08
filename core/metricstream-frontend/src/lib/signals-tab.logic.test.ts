import { describe, expect, it } from "bun:test";
import { readExploreQueryParams } from "@checkstack/dashboards-common";
import type { StreamMetricName } from "@checkstack/metricstream-common";
import {
  applySignalsFiltersPatch,
  emptySignalsFilters,
} from "@checkstack/telemetry-common";
import {
  groupMetricNames,
  metricsOpenAsQueryHref,
  toMetricStreamScope,
  metricsTabCount,
} from "./signals-tab.logic";

function entry(
  name: string,
  streamId: string,
  type: StreamMetricName["type"] = "gauge",
): StreamMetricName {
  return {
    name,
    streamId,
    type,
    counterKind: null,
    unit: null,
    help: null,
    seriesCount: 2,
    lastSeenAt: new Date(0),
  };
}

describe("toMetricStreamScope", () => {
  it("maps stream and system filters", () => {
    const filters = applySignalsFiltersPatch({
      filters: emptySignalsFilters(),
      patch: { system: ["y"] },
    });
    expect(toMetricStreamScope({ filters })).toEqual({ systemIds: ["y"] });
  });
});

describe("groupMetricNames", () => {
  it("folds a metric present on several streams into one sorted row", () => {
    const groups = groupMetricNames({
      names: [entry("cpu", "a"), entry("http_total", "a"), entry("cpu", "b")],
    });
    expect(groups.map((group) => [group.name, group.streamIds, group.seriesCount])).toEqual([
      ["cpu", ["a", "b"], 4],
      ["http_total", ["a"], 2],
    ]);
  });
});

describe("metricsOpenAsQueryHref", () => {
  const filters = emptySignalsFilters();
  it("needs a metric on exactly one stream", () => {
    const [shared] = groupMetricNames({
      names: [entry("cpu", "a"), entry("cpu", "b")],
    });
    expect(metricsOpenAsQueryHref({ filters, group: undefined })).toBeUndefined();
    expect(metricsOpenAsQueryHref({ filters, group: shared })).toBeUndefined();
  });

  it("uses rate for counters", () => {
    const [counter] = groupMetricNames({
      names: [entry("http_total", "a", "counter")],
    });
    const href = metricsOpenAsQueryHref({ filters, group: counter });
    const seed = readExploreQueryParams({
      params: new URLSearchParams(href?.split("?")[1]),
    });
    expect(seed?.dataSourceId).toBe("metricstream.metric");
    expect(seed?.query).toEqual({
      streamId: "a",
      metricName: "http_total",
      labelFilters: [],
      aggregation: "rate",
      groupBy: "",
    });
  });
});

describe("metricsTabCount", () => {
  it("counts readable streams and those with problems", () => {
    expect(metricsTabCount({ summaries: [{ droppedSeriesCount: 0 }, { droppedSeriesCount: 5 }] })).toEqual(
      { total: 2, problems: 1 },
    );
  });

  it("is zero without streams", () => {
    expect(metricsTabCount({ summaries: [] })).toEqual({ total: 0, problems: 0 });
  });
});
