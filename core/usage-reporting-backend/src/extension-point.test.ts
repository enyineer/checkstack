import { describe, expect, it } from "bun:test";
import { createUsageMetricsRegistry } from "./extension-point";

const meta = { pluginId: "incident" };

describe("usage metrics registry", () => {
  it("drops increments until the sink is attached", () => {
    const registry = createUsageMetricsRegistry();
    const counter = registry.extensionPoint.registerFeatureCounter({ name: "incidents_opened" }, meta);
    expect(() => counter.increment()).not.toThrow();
    const seen: Array<{ key: string; by: number }> = [];
    registry.attachSink((event) => seen.push(event));
    counter.increment();
    counter.increment({ label: "http", by: 3 });
    expect(seen).toEqual([
      { key: "incident.incidents_opened", by: 1 },
      { key: "incident.incidents_opened.http", by: 3 },
    ]);
  });

  it("drops invalid labels and amounts instead of recording them", () => {
    const registry = createUsageMetricsRegistry();
    const counter = registry.extensionPoint.registerFeatureCounter({ name: "tool_calls" }, { pluginId: "ai" });
    const seen: string[] = [];
    registry.attachSink(({ key }) => seen.push(key));
    counter.increment({ label: "a user typed this sentence" });
    counter.increment({ label: "ok", by: 0 });
    counter.increment({ label: "ok", by: Number.NaN });
    expect(seen).toEqual([]);
  });

  it("never throws from increment even when the sink throws", () => {
    const registry = createUsageMetricsRegistry();
    const counter = registry.extensionPoint.registerFeatureCounter({ name: "x" }, meta);
    registry.attachSink(() => {
      throw new Error("db down");
    });
    expect(() => counter.increment()).not.toThrow();
  });

  it("prefixes sizes and gauges with the plugin id and rejects duplicates", () => {
    const registry = createUsageMetricsRegistry();
    registry.extensionPoint.registerSizeMetric({ key: "systems", collect: async () => 1 }, { pluginId: "catalog" });
    registry.extensionPoint.registerFeatureGauge({ name: "by_strategy", collect: async () => ({}) }, { pluginId: "healthcheck" });
    expect(registry.sizes().map((s) => s.key)).toEqual(["catalog.systems"]);
    expect(registry.gauges().map((g) => g.prefix)).toEqual(["healthcheck.by_strategy"]);
    expect(() =>
      registry.extensionPoint.registerSizeMetric({ key: "systems", collect: async () => 1 }, { pluginId: "catalog" }),
    ).toThrow();
  });

  it("rejects names that are not ids", () => {
    const registry = createUsageMetricsRegistry();
    expect(() =>
      registry.extensionPoint.registerSizeMetric({ key: "my systems!", collect: async () => 1 }, meta),
    ).toThrow();
  });

  it("records which labelled metrics fold third-party labels, and where", () => {
    const registry = createUsageMetricsRegistry();
    registry.extensionPoint.registerFeatureCounter(
      { name: "tool_calls", pluginScopedLabels: { foldInto: "third_party" } },
      { pluginId: "ai" },
    );
    registry.extensionPoint.registerFeatureGauge(
      { name: "by_strategy", collect: async () => ({}), pluginScopedLabels: { foldInto: "other" } },
      { pluginId: "healthcheck" },
    );
    registry.extensionPoint.registerFeatureCounter({ name: "plain" }, { pluginId: "ai" });
    expect(Object.fromEntries(registry.labelFolds())).toEqual({
      "ai.tool_calls": "third_party",
      "healthcheck.by_strategy": "other",
    });
    expect(() =>
      registry.extensionPoint.registerFeatureCounter(
        { name: "bad", pluginScopedLabels: { foldInto: "not valid!" } },
        { pluginId: "ai" },
      ),
    ).toThrow();
  });
});
