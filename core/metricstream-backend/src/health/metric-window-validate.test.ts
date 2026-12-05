import { describe, it, expect } from "bun:test";
import type { MetricType } from "@checkstack/metricstream-common";
import { MetricWindowCollector } from "./metric-window-collector";
import { readMetricNames } from "./metric-references";

// Semantic validation of the metric-window collector: the part of
// `validateConfiguration` that needs the stream's metric types.

const TYPES: Record<string, MetricType> = {
  requests_total: "counter",
  memory_available_bytes: "gauge",
  memory_total_bytes: "gauge",
};

function collectorWithTypes() {
  const lookups: Array<{ streamId: string; metricName: string }> = [];
  const collector = new MetricWindowCollector({
    lookupMetricType: async ({ streamId, metricName }) => {
      lookups.push({ streamId, metricName });
      return TYPES[metricName] ?? null;
    },
  });
  return { collector, lookups };
}

const parse = (raw: Record<string, unknown>) =>
  new MetricWindowCollector().config.schema.parse(raw);

describe("MetricWindowCollector.validateConfig", () => {
  it("rejects increase on a gauge with a path and a fix", async () => {
    const { collector, lookups } = collectorWithTypes();
    const issues = await collector.validateConfig({
      config: parse({
        metricName: "memory_available_bytes",
        denominatorMetricName: "memory_total_bytes",
        numeratorField: "increase",
        denominatorField: "lastValue",
      }),
      strategyConfig: { streamId: "s1" },
    });
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toEqual(["numeratorField"]);
    expect(issues[0].message).toContain("lastValue");
    expect(lookups).toEqual([
      { streamId: "s1", metricName: "memory_available_bytes" },
      { streamId: "s1", metricName: "memory_total_bytes" },
    ]);
  });

  it("accepts a counter/counter error rate", async () => {
    const { collector } = collectorWithTypes();
    const issues = await collector.validateConfig({
      config: parse({
        metricName: "requests_total",
        labelFilters: [{ key: "code", value: "502" }],
        denominatorMetricName: "requests_total",
        numeratorField: "increase",
        denominatorField: "increase",
      }),
      strategyConfig: { streamId: "s1" },
    });
    expect(issues).toEqual([]);
  });

  it("skips type lookups for a plain check and without a stream", async () => {
    const { collector, lookups } = collectorWithTypes();
    await collector.validateConfig({
      config: parse({ metricName: "requests_total" }),
      strategyConfig: { streamId: "s1" },
    });
    await collector.validateConfig({
      config: parse({
        metricName: "requests_total",
        denominatorMetricName: "requests_total",
        numeratorField: "increase",
        denominatorField: "increase",
      }),
      strategyConfig: {},
    });
    expect(lookups).toEqual([]);
  });
});

describe("readMetricNames (retention protection)", () => {
  it("protects the denominator metric of a ratio check too", () => {
    expect(
      readMetricNames({
        metricName: "a_total",
        denominatorMetricName: "b_total",
      }),
    ).toEqual(["a_total", "b_total"]);
    expect(readMetricNames({ metricName: "a_total", denominatorMetricName: "" })).toEqual([
      "a_total",
    ]);
  });
});
