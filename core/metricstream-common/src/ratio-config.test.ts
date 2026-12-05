import { describe, it, expect } from "bun:test";
import {
  MetricWindowCollectorConfigSchema,
  collectRatioConfigIssues,
  collectRatioTypeIssues,
  isRatioEnabled,
} from "./schemas";

describe("metric-window ratio config (structural)", () => {
  const base = { metricName: "requests_total" };

  it("keeps a plain (non-ratio) config valid and unchanged", () => {
    const parsed = MetricWindowCollectorConfigSchema.parse(base);
    expect(parsed.denominatorMetricName).toBeUndefined();
    expect(parsed.denominatorLabelFilters).toEqual([]);
  });

  it("accepts a complete ratio config", () => {
    const result = MetricWindowCollectorConfigSchema.safeParse({
      ...base,
      labelFilters: [{ key: "code", value: "502" }],
      denominatorMetricName: "requests_total",
      numeratorField: "increase",
      denominatorField: "increase",
      minDenominator: 20,
    });
    expect(result.success).toBe(true);
  });

  it("accepts a groupBy ratio config", () => {
    const result = MetricWindowCollectorConfigSchema.safeParse({
      metricName: "trpc_calls",
      labelFilters: [{ key: "status", value: "error" }],
      denominatorMetricName: "trpc_calls",
      numeratorField: "increase",
      denominatorField: "increase",
      groupBy: "procedure",
    });
    expect(result.success).toBe(true);
  });

  it("requires both operand fields once a denominator is set, reporting both", () => {
    const result = MetricWindowCollectorConfigSchema.safeParse({
      ...base,
      denominatorMetricName: "requests_total",
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join("."));
    expect(paths).toEqual(["numeratorField", "denominatorField"]);
  });

  it("rejects an unknown operand field and a negative minDenominator", () => {
    expect(
      MetricWindowCollectorConfigSchema.safeParse({
        ...base,
        denominatorMetricName: "x",
        numeratorField: "p95",
        denominatorField: "increase",
      }).success,
    ).toBe(false);
    expect(
      MetricWindowCollectorConfigSchema.safeParse({
        ...base,
        denominatorMetricName: "x",
        numeratorField: "increase",
        denominatorField: "increase",
        minDenominator: -1,
      }).success,
    ).toBe(false);
  });

  it("treats a blank denominator as no ratio (an editor that cleared the field)", () => {
    expect(isRatioEnabled({ denominatorMetricName: "  " })).toBe(false);
    expect(
      collectRatioConfigIssues({ denominatorMetricName: "", numeratorField: "increase" }),
    ).toEqual([]);
  });
});

describe("metric-window ratio config (metric types)", () => {
  const ratio = {
    denominatorMetricName: "total",
    numeratorField: "increase" as const,
    denominatorField: "increase" as const,
  };

  it("accepts counter-only fields on counters", () => {
    expect(
      collectRatioTypeIssues({
        config: ratio,
        numeratorType: "counter",
        denominatorType: "counter",
      }),
    ).toEqual([]);
  });

  it("rejects increase / ratePerSecond on a gauge, per side", () => {
    const issues = collectRatioTypeIssues({
      config: { ...ratio, denominatorField: "ratePerSecond" },
      numeratorType: "gauge",
      denominatorType: "gauge",
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      ["numeratorField"],
      ["denominatorField"],
    ]);
    expect(issues[0].message).toContain("numerator metric is a gauge");
  });

  it("accepts value fields on gauges", () => {
    expect(
      collectRatioTypeIssues({
        config: { ...ratio, numeratorField: "lastValue", denominatorField: "lastValue" },
        numeratorType: "gauge",
        denominatorType: "gauge",
      }),
    ).toEqual([]);
  });

  it("does not judge a metric the stream has not seen yet", () => {
    expect(
      collectRatioTypeIssues({
        config: ratio,
        numeratorType: null,
        denominatorType: null,
      }),
    ).toEqual([]);
  });

  it("flags ratio fields left over without a denominator", () => {
    const issues = collectRatioTypeIssues({
      config: {
        numeratorField: "increase",
        minDenominator: 5,
        groupBy: "procedure",
        denominatorLabelFilters: [{ key: "a", value: "b" }],
      },
      numeratorType: "counter",
      denominatorType: null,
    });
    expect(issues.map((issue) => issue.path[0])).toEqual([
      "numeratorField",
      "minDenominator",
      "groupBy",
      "denominatorLabelFilters",
    ]);
  });
});
