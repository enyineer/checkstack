import { describe, expect, it } from "bun:test";
import { createUsageMetricsRegistry } from "./extension-point";

const meta = { pluginId: "incident" };

/** The handle one contributing plugin receives. */
function handleFor({
  registry,
  pluginId,
}: {
  registry: ReturnType<typeof createUsageMetricsRegistry>;
  pluginId: string;
}) {
  return registry.extensionPoint({ plugin: { pluginId } });
}

describe("usage metrics registry", () => {
  it("drops increments until the sink is attached", () => {
    const registry = createUsageMetricsRegistry();
    const counter = handleFor({
      registry,
      pluginId: meta.pluginId,
    }).register({ kind: "counter", name: "incidents_opened" });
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
    const counter = handleFor({
      registry,
      pluginId: "ai",
    }).register({ kind: "counter", name: "tool_calls" });
    const seen: string[] = [];
    registry.attachSink(({ key }) => seen.push(key));
    counter.increment({ label: "a user typed this sentence" });
    counter.increment({ label: "ok", by: 0 });
    counter.increment({ label: "ok", by: Number.NaN });
    expect(seen).toEqual([]);
  });

  it("never throws from increment even when the sink throws", () => {
    const registry = createUsageMetricsRegistry();
    const counter = handleFor({
      registry,
      pluginId: meta.pluginId,
    }).register({ kind: "counter", name: "x" });
    registry.attachSink(() => {
      throw new Error("db down");
    });
    expect(() => counter.increment()).not.toThrow();
  });

  it("prefixes sizes and gauges with the plugin id and rejects duplicates", () => {
    const registry = createUsageMetricsRegistry();
    const catalog = handleFor({ registry, pluginId: "catalog" });
    catalog.register({ kind: "size", key: "systems", collect: async () => 1 });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge",
      name: "by_strategy",
      collect: async () => ({}),
    });
    expect(registry.sizes().map((s) => s.key)).toEqual(["catalog.systems"]);
    expect(registry.gauges().map((g) => g.prefix)).toEqual([
      "healthcheck.by_strategy",
    ]);
    expect(() =>
      catalog.register({ kind: "size", key: "systems", collect: async () => 1 }),
    ).toThrow();
  });

  it("rejects names that are not ids", () => {
    const registry = createUsageMetricsRegistry();
    expect(() =>
      handleFor({
        registry,
        pluginId: meta.pluginId,
      }).register({ kind: "size", key: "my systems!", collect: async () => 1 }),
    ).toThrow();
  });

  it("records which labelled metrics fold third-party labels, and where", () => {
    const registry = createUsageMetricsRegistry();
    const ai = handleFor({ registry, pluginId: "ai" });
    ai.register({ kind: "counter",
      name: "tool_calls",
      pluginScopedLabels: { foldInto: "third_party" },
    });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge",
      name: "by_strategy",
      collect: async () => ({}),
      pluginScopedLabels: { foldInto: "other" },
    });
    ai.register({ kind: "counter", name: "plain" });
    expect(Object.fromEntries(registry.labelFolds())).toEqual({
      "ai.tool_calls": "third_party",
      "healthcheck.by_strategy": "other",
    });
    expect(() =>
      ai.register({ kind: "counter",
        name: "bad",
        pluginScopedLabels: { foldInto: "not valid!" },
      }),
    ).toThrow();
  });
});
