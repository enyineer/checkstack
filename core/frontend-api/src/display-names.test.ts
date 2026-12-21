import { beforeEach, describe, expect, it } from "bun:test";
import {
  createBatchLoader,
  getDisplayNameNamespace,
  namespaceNoun,
  registerDisplayNameNamespace,
  resolveDefinitionNames,
  unknownDefinitionLabel,
  unregisterDisplayNameNamespace,
  type DefinitionNameEntry,
} from "./display-names";

describe("createBatchLoader", () => {
  it("coalesces same-tick loads into one batch and dedupes ids", async () => {
    const calls: string[][] = [];
    const loader = createBatchLoader<string>({
      batch: async (ids) => {
        calls.push(ids);
        return new Map(ids.map((id) => [id, `name-${id}`]));
      },
    });
    const results = await Promise.all([loader.load("a"), loader.load("b"), loader.load("a")]);
    expect(results).toEqual(["name-a", "name-b", "name-a"]);
    expect(calls).toEqual([["a", "b"]]);
  });

  it("resolves a missing id to undefined and propagates a batch failure", async () => {
    const loader = createBatchLoader<string>({ batch: async () => new Map() });
    expect(await loader.load("x")).toBeUndefined();
    const failing = createBatchLoader<string>({
      batch: async () => {
        throw new Error("boom");
      },
    });
    await expect(failing.load("x")).rejects.toThrow("boom");
  });
});

describe("resolveDefinitionNames", () => {
  const known = (name: string): DefinitionNameEntry => ({ status: "known", name });

  it("prefers the saved label over the registry", () => {
    const [one] = resolveDefinitionNames({
      requests: [{ id: "a.b", saved: "Frozen name" }],
      entries: new Map([["a.b", known("Registry name")]]),
      noun: "collector",
    });
    expect(one).toEqual({ loading: false, known: true, name: "Frozen name" });
  });

  it("uses the registry, and is loading (never Unknown) while the lookup runs", () => {
    const [a, b] = resolveDefinitionNames({
      requests: [{ id: "a" }, { id: "b" }],
      entries: new Map<string, DefinitionNameEntry>([
        ["a", known("Alpha")],
        ["b", { status: "loading" }],
      ]),
      noun: "collector",
    });
    expect(a).toEqual({ loading: false, known: true, name: "Alpha" });
    expect(b).toEqual({ loading: true });
  });

  it("treats an id with no entry as loading", () => {
    const [a] = resolveDefinitionNames({ requests: [{ id: "a" }], entries: new Map(), noun: "x" });
    expect(a).toEqual({ loading: true });
  });

  it("names a single unknown id without a number", () => {
    const [a] = resolveDefinitionNames({
      requests: [{ id: "gone" }],
      entries: new Map<string, DefinitionNameEntry>([["gone", { status: "unknown" }]]),
      noun: "collector",
    });
    expect(a).toEqual({ loading: false, known: false, name: "Unknown collector" });
  });

  it("numbers distinct unknown ids in order and gives repeats the same number", () => {
    const unknown: DefinitionNameEntry = { status: "unknown" };
    const result = resolveDefinitionNames({
      requests: [{ id: "x" }, { id: "ok" }, { id: "y" }, { id: "x" }],
      entries: new Map<string, DefinitionNameEntry>([
        ["x", unknown],
        ["y", unknown],
        ["ok", known("Fine")],
      ]),
      noun: "collector",
    });
    expect(result.map((r) => (r.loading ? "..." : r.name))).toEqual([
      "Unknown collector #1",
      "Fine",
      "Unknown collector #2",
      "Unknown collector #1",
    ]);
  });

  it("falls back to a generic noun when no namespace is registered", () => {
    expect(unknownDefinitionLabel({ noun: undefined })).toBe("Unknown item");
  });

  it("never derives a label from the raw id", () => {
    const [a] = resolveDefinitionNames({
      requests: [{ id: "metricstream.metric-window" }],
      entries: new Map<string, DefinitionNameEntry>([
        ["metricstream.metric-window", { status: "unknown" }],
      ]),
      noun: "collector",
    });
    expect(JSON.stringify(a)).not.toContain("metric-window");
  });
});

describe("namespace registry", () => {
  beforeEach(() => unregisterDisplayNameNamespace({ namespace: "demo" }));

  it("registers, exposes the noun and refuses a second owner", () => {
    const def = { namespace: "demo", noun: "demo thing", resolve: async () => ({}) };
    registerDisplayNameNamespace({ def, pluginId: "p1" });
    expect(getDisplayNameNamespace({ namespace: "demo" })).toBe(def);
    expect(namespaceNoun({ namespace: "demo" })).toBe("demo thing");
    registerDisplayNameNamespace({ def, pluginId: "p1" });
    expect(() => registerDisplayNameNamespace({ def, pluginId: "p2" })).toThrow();
  });
});
