import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { createUsageMetricsRegistry } from "./extension-point";

const meta = { pluginId: "incident" };
const d = { label: "L", description: "D" } as const;

/** The handle one contributing plugin receives. */
function handleFor({
  registry,
  pluginId,
}: {
  registry: ReturnType<typeof createUsageMetricsRegistry>;
  pluginId: string;
}) {
  return registry.extensionPoint({ plugin: testPluginMetadata({ pluginId }) });
}

describe("usage metrics registry", () => {
  it("drops increments until the sink is attached", () => {
    const registry = createUsageMetricsRegistry();
    const counter = handleFor({
      registry,
      pluginId: meta.pluginId,
    }).register({ kind: "counter", ...d, name: "incidents_opened" });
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
    }).register({ kind: "counter", ...d, name: "tool_calls" });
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
    }).register({ kind: "counter", ...d, name: "x" });
    registry.attachSink(() => {
      throw new Error("db down");
    });
    expect(() => counter.increment()).not.toThrow();
  });

  it("prefixes sizes and gauges with the plugin id and rejects duplicates", () => {
    const registry = createUsageMetricsRegistry();
    const catalog = handleFor({ registry, pluginId: "catalog" });
    catalog.register({ kind: "size", ...d, name: "systems", collect: async () => 1 });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge", ...d,
      name: "by_strategy",
      collect: async () => ({}),
    });
    expect(registry.sizes().map((s) => s.key)).toEqual(["catalog.systems"]);
    expect(registry.gauges().map((g) => g.prefix)).toEqual([
      "healthcheck.by_strategy",
    ]);
    expect(() =>
      catalog.register({ kind: "size", ...d, name: "systems", collect: async () => 1 }),
    ).toThrow(/Duplicate usage-reporting\.size "catalog\.systems"/);
    expect(() =>
      handleFor({ registry, pluginId: "healthcheck" }).register({
        kind: "gauge", ...d,
        name: "by_strategy",
        collect: async () => ({}),
      }),
    ).toThrow(/Duplicate usage-reporting\.gauge "healthcheck\.by_strategy"/);
    const counterDef = { kind: "counter", ...d, name: "dup" } as const;
    catalog.register(counterDef);
    expect(() => catalog.register(counterDef)).toThrow(
      /Duplicate usage-reporting\.counter "catalog\.dup"/,
    );
  });

  it("drops an uninstalled plugin's metrics, folds and counter increments", () => {
    const registry = createUsageMetricsRegistry();
    const gone = handleFor({ registry, pluginId: "metrics-uninstalled" });
    const kept = handleFor({ registry, pluginId: "metrics-kept" });
    gone.register({ kind: "size", ...d, name: "things", collect: async () => 1 });
    gone.register({
      kind: "gauge", ...d,
      name: "by_kind",
      collect: async () => ({}),
      pluginScopedLabels: { foldInto: "other" },
    });
    const goneCounter = gone.register({
      kind: "counter", ...d,
      name: "clicks",
      pluginScopedLabels: { foldInto: "other" },
    });
    kept.register({ kind: "size", ...d, name: "stuff", collect: async () => 2 });
    const keptCounter = kept.register({ kind: "counter", ...d, name: "taps" });
    const seen: string[] = [];
    registry.attachSink(({ key }) => seen.push(key));

    unregisterAllRegistriesByOwner({ pluginId: "metrics-uninstalled" });
    goneCounter.increment();
    keptCounter.increment();

    expect(registry.sizes().map((s) => s.key)).toEqual(["metrics-kept.stuff"]);
    expect(registry.gauges()).toEqual([]);
    expect([...registry.labelFolds()]).toEqual([]);
    expect(seen).toEqual(["metrics-kept.taps"]);
  });

  it("rejects names that are not ids", () => {
    const registry = createUsageMetricsRegistry();
    expect(() =>
      handleFor({
        registry,
        pluginId: meta.pluginId,
      }).register({ kind: "size", ...d, name: "my systems!", collect: async () => 1 }),
    ).toThrow();
  });

  it("records which labelled metrics fold third-party labels, and where", () => {
    const registry = createUsageMetricsRegistry();
    const ai = handleFor({ registry, pluginId: "ai" });
    ai.register({ kind: "counter", ...d,
      name: "tool_calls",
      pluginScopedLabels: { foldInto: "third_party" },
    });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge", ...d,
      name: "by_strategy",
      collect: async () => ({}),
      pluginScopedLabels: { foldInto: "other" },
    });
    ai.register({ kind: "counter", ...d, name: "plain" });
    expect(Object.fromEntries(registry.labelFolds())).toEqual({
      "ai.tool_calls": "third_party",
      "healthcheck.by_strategy": "other",
    });
    expect(() =>
      ai.register({ kind: "counter", ...d,
        name: "bad",
        pluginScopedLabels: { foldInto: "not valid!" },
      }),
    ).toThrow();
  });

  it("declares a consent level, defaulting sizes to basic and the rest to usage", () => {
    const registry = createUsageMetricsRegistry();
    const h = handleFor({ registry, pluginId: "lvl" });
    h.register({ kind: "size", ...d, name: "a", collect: async () => 1 });
    h.register({ kind: "size", ...d, name: "b", level: "usage", collect: async () => 1 });
    h.register({ kind: "gauge", ...d, name: "g", collect: async () => ({}) });
    h.register({ kind: "counter", ...d, name: "c", unit: "clicks" });
    expect(
      registry.metrics().map((m) => `${m.key}:${m.kind}:${m.level}`),
    ).toEqual(["lvl.a:size:basic", "lvl.b:size:usage", "lvl.c:counter:usage", "lvl.g:gauge:usage"]);
    expect(registry.metrics().find((m) => m.key === "lvl.c")?.unit).toBe("clicks");
  });

  it("removes an uninstalled plugin's metric descriptions with it", () => {
    const registry = createUsageMetricsRegistry();
    handleFor({ registry, pluginId: "info-gone" }).register({
      kind: "size", ...d, name: "x", collect: async () => 1,
    });
    unregisterAllRegistriesByOwner({ pluginId: "info-gone" });
    expect(registry.metrics()).toEqual([]);
  });

  it("drops counter labels outside the declared allow-list or pattern", () => {
    const registry = createUsageMetricsRegistry();
    const h = handleFor({ registry, pluginId: "lab" });
    const list = h.register({ kind: "counter", ...d, name: "l", labels: ["http", "tcp"] });
    const pattern = h.register({ kind: "counter", ...d, name: "p", labels: /^lab_/ });
    const seen: string[] = [];
    registry.attachSink(({ key }) => seen.push(key));
    list.increment({ label: "http" });
    list.increment({ label: "icmp" });
    pattern.increment({ label: "lab_x" });
    pattern.increment({ label: "other" });
    expect(seen).toEqual(["lab.l.http", "lab.p.lab_x"]);
  });

  it("filters gauge keys through the declared allow-list", () => {
    const registry = createUsageMetricsRegistry();
    handleFor({ registry, pluginId: "gl" }).register({
      kind: "gauge", ...d, name: "g", labels: ["ok"], collect: async () => ({}),
    });
    const [gauge] = registry.gauges();
    expect(gauge?.allows("ok")).toBe(true);
    expect(gauge?.allows("secret-host")).toBe(false);
    expect(gauge?.allows("bad label!")).toBe(false);
  });
});
