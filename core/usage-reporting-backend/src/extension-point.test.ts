import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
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
    }).register({ kind: "counter", ...d, id: "incidents_opened" });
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
    }).register({ kind: "counter", ...d, id: "tool_calls" });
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
    }).register({ kind: "counter", ...d, id: "x" });
    registry.attachSink(() => {
      throw new Error("db down");
    });
    expect(() => counter.increment()).not.toThrow();
  });

  it("prefixes sizes and gauges with the plugin id and rejects duplicates", () => {
    const registry = createUsageMetricsRegistry();
    const catalog = handleFor({ registry, pluginId: "catalog" });
    catalog.register({ kind: "size", ...d, id: "systems", collect: async () => 1 });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge", ...d,
      id: "by_strategy",
      collect: async () => ({}),
    });
    expect(registry.sizes().map((s) => s.key)).toEqual(["catalog.systems"]);
    expect(registry.gauges().map((g) => g.prefix)).toEqual([
      "healthcheck.by_strategy",
    ]);
    expect(() =>
      catalog.register({ kind: "size", ...d, id: "systems", collect: async () => 1 }),
    ).toThrow(/Duplicate usage-reporting\.size "catalog\.systems"/);
    expect(() =>
      handleFor({ registry, pluginId: "healthcheck" }).register({
        kind: "gauge", ...d,
        id: "by_strategy",
        collect: async () => ({}),
      }),
    ).toThrow(/Duplicate usage-reporting\.gauge "healthcheck\.by_strategy"/);
    const counterDef = { kind: "counter", ...d, id: "dup" } as const;
    catalog.register(counterDef);
    expect(() => catalog.register(counterDef)).toThrow(
      /Duplicate usage-reporting\.counter "catalog\.dup"/,
    );
  });

  it("drops an uninstalled plugin's metrics, folds and counter increments", () => {
    const registry = createUsageMetricsRegistry();
    const gone = handleFor({ registry, pluginId: "metrics-uninstalled" });
    const kept = handleFor({ registry, pluginId: "metrics-kept" });
    gone.register({ kind: "size", ...d, id: "things", collect: async () => 1 });
    gone.register({
      kind: "gauge", ...d,
      id: "by_kind",
      collect: async () => ({}),
      pluginScopedLabels: { foldInto: "other" },
    });
    const goneCounter = gone.register({
      kind: "counter", ...d,
      id: "clicks",
      pluginScopedLabels: { foldInto: "other" },
    });
    kept.register({ kind: "size", ...d, id: "stuff", collect: async () => 2 });
    const keptCounter = kept.register({ kind: "counter", ...d, id: "taps" });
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
      }).register({ kind: "size", ...d, id: "my systems!", collect: async () => 1 }),
    ).toThrow();
  });

  it("records which labelled metrics fold third-party labels, and where", () => {
    const registry = createUsageMetricsRegistry();
    const ai = handleFor({ registry, pluginId: "ai" });
    ai.register({ kind: "counter", ...d,
      id: "tool_calls",
      pluginScopedLabels: { foldInto: "third_party" },
    });
    handleFor({ registry, pluginId: "healthcheck" }).register({ kind: "gauge", ...d,
      id: "by_strategy",
      collect: async () => ({}),
      pluginScopedLabels: { foldInto: "other" },
    });
    ai.register({ kind: "counter", ...d, id: "plain" });
    expect(Object.fromEntries(registry.labelFolds())).toEqual({
      "ai.tool_calls": "third_party",
      "healthcheck.by_strategy": "other",
    });
    expect(() =>
      ai.register({ kind: "counter", ...d,
        id: "bad",
        pluginScopedLabels: { foldInto: "not valid!" },
      }),
    ).toThrow();
  });

  it("declares a consent level, defaulting sizes to basic and the rest to usage", () => {
    const registry = createUsageMetricsRegistry();
    const h = handleFor({ registry, pluginId: "lvl" });
    h.register({ kind: "size", ...d, id: "a", collect: async () => 1 });
    h.register({ kind: "size", ...d, id: "b", level: "usage", collect: async () => 1 });
    h.register({ kind: "gauge", ...d, id: "g", collect: async () => ({}) });
    h.register({ kind: "counter", ...d, id: "c", unit: "clicks" });
    expect(
      registry.metrics().map((m) => `${m.key}:${m.kind}:${m.level}`),
    ).toEqual(["lvl.a:size:basic", "lvl.b:size:usage", "lvl.c:counter:usage", "lvl.g:gauge:usage"]);
    expect(registry.metrics().find((m) => m.key === "lvl.c")?.unit).toBe("clicks");
  });

  it("removes an uninstalled plugin's metric descriptions with it", () => {
    const registry = createUsageMetricsRegistry();
    handleFor({ registry, pluginId: "info-gone" }).register({
      kind: "size", ...d, id: "x", collect: async () => 1,
    });
    unregisterAllRegistriesByOwner({ pluginId: "info-gone" });
    expect(registry.metrics()).toEqual([]);
  });

  it("drops counter labels outside the declared allow-list or pattern", () => {
    const registry = createUsageMetricsRegistry();
    const h = handleFor({ registry, pluginId: "lab" });
    const list = h.register({ kind: "counter", ...d, id: "l", labels: ["http", "tcp"] });
    const pattern = h.register({ kind: "counter", ...d, id: "p", labels: /^lab_/ });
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
      kind: "gauge", ...d, id: "g", labels: ["ok"], collect: async () => ({}),
    });
    const [gauge] = registry.gauges();
    expect(gauge?.allows("ok")).toBe(true);
    expect(gauge?.allows("secret-host")).toBe(false);
    expect(gauge?.allows("bad label!")).toBe(false);
  });
});
