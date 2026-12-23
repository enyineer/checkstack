import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { defineAccessRule, testPluginMetadata } from "@checkstack/common";
import { defineTriageIssueKind } from "@checkstack/triage-common";
import { createTriageRegistry } from "./registry";

const rule = defineAccessRule({ plugin: testPluginMetadata({ pluginId: "healthcheck" }), label: "Status", labelPlural: "Statuses", resource: "status", level: "read", description: "s" });
const kindOf = (pluginId: string) =>
  defineTriageIssueKind({ plugin: { pluginId }, id: "thing", label: "T", reason: "T" });
const source = (pluginId: string) => ({
  sourceId: `${pluginId}.issues`,
  title: "Test issues",
  kinds: [kindOf(pluginId)] as const,
  accessRule: rule,
  readAll: async () => [],
});
const taskSource = (pluginId: string) => ({
  sourceId: `${pluginId}.tasks`,
  title: "Test tasks",
  kinds: [{ id: `${pluginId}.task`, label: "Task" }] as const,
  readForPrincipal: async () => ({ accessible: true, tasks: [] }),
});

describe("triage registry ownership", () => {
  it("throws on a duplicate in every id-keyed contribution, naming both plugins", () => {
    const registry = createTriageRegistry();
    const a = testPluginMetadata({ pluginId: "first" });
    const b = testPluginMetadata({ pluginId: "second" });

    // A source id must be qualified by its contributor, so a clash across two
    // plugins is a spoof attempt and is refused as one.
    registry.addTaskSource({ source: taskSource("first"), owner: a });
    expect(() =>
      registry.addTaskSource({ source: taskSource("first"), owner: b }),
    ).toThrow();
    expect(() =>
      registry.addTaskSource({ source: taskSource("first"), owner: a }),
    ).toThrow(/first/);

    const timeline = {
      sourceId: "first.tl",
      title: "Test timeline",
      accessRule: rule,
      readTimelines: async () => ({}),
    };
    registry.addTimeline({ provider: timeline, owner: a });
    expect(() =>
      registry.addTimeline({ provider: timeline, owner: b }),
    ).toThrow();

    const gap = {
      id: "first.g",
      label: "G",
      describe: async () => ({ systemIds: [] }),
    };
    registry.addCoverageGap({ gap, owner: a });
    expect(() => registry.addCoverageGap({ gap, owner: b })).toThrow();

    const view = {
      view: "first.view",
      authorizeCreate: async () => ({ ok: true as const }),
      read: async () => ({ state: "unavailable" as const, revoke: false }),
    };
    registry.addWallView({ provider: view, owner: a });
    expect(() => registry.addWallView({ provider: view, owner: b })).toThrow();

    registry.setDirectory({
      directory: { describeSystems: async () => [] },
      owner: a,
    });
    expect(() =>
      registry.setDirectory({
        directory: { describeSystems: async () => [] },
        owner: b,
      }),
    ).toThrow(/first.*second/);
  });

  it("refuses an id or kind a plugin does not own", () => {
    const registry = createTriageRegistry();
    expect(() =>
      registry.addSource({
        source: source("other"),
        owner: testPluginMetadata({ pluginId: "squatter" }),
      }),
    ).toThrow(/squatter/);
    expect(() =>
      registry.addSource({
        source: { ...source("mine"), kinds: [kindOf("other")] as const },
        owner: testPluginMetadata({ pluginId: "mine" }),
      }),
    ).toThrow(/mine/);
    expect(() =>
      registry.addScope({
        provider: {
          scope: "other.teams",
          label: "T",
          summary: "T",
          resolveSystemIds: async () => ({ kind: "unavailable" }),
        },
        owner: testPluginMetadata({ pluginId: "mine" }),
      }),
    ).toThrow();
  });

  it("removes an uninstalled plugin's contributions and unsubscribes its sources", () => {
    const registry = createTriageRegistry();
    const gone = testPluginMetadata({ pluginId: "triage-uninstalled" });
    const kept = testPluginMetadata({ pluginId: "triage-kept" });
    let unsubscribed = 0;

    registry.addSource({
      source: source("triage-uninstalled"),
      owner: gone,
      unsubscribe: () => {
        unsubscribed += 1;
      },
    });
    registry.addSource({ source: source("triage-kept"), owner: kept });
    registry.addScope({
      provider: {
        scope: "triage-uninstalled.teams",
        label: "T",
        summary: "T",
        resolveSystemIds: async () => ({ kind: "unavailable" }),
      },
      owner: gone,
    });
    registry.addScope({
      provider: {
        scope: "triage-kept.starred",
        label: "S",
        summary: "S",
        aliases: ["starred"],
        resolveSystemIds: async () => ({ kind: "unavailable" }),
      },
      owner: kept,
    });
    registry.setDirectory({
      directory: { describeSystems: async () => [] },
      owner: gone,
    });
    registry.addResponderProvider({
      provider: { respondersOf: async () => new Map() },
      owner: gone,
    });
    registry.addResponderProvider({
      provider: { respondersOf: async () => new Map() },
      owner: kept,
    });
    registry.addCoverageGap({
      gap: {
        id: "triage-uninstalled.gap",
        label: "G",
        describe: async () => ({ systemIds: [] }),
      },
      owner: gone,
    });

    unregisterAllRegistriesByOwner(testPluginMetadata({ pluginId: gone.pluginId }));

    expect(registry.sources.map((s) => s.sourceId)).toEqual([
      "triage-kept.issues",
    ]);
    expect(registry.kinds.map((k) => k.id)).toEqual(["triage-kept.thing"]);
    expect([...registry.scopes.keys()]).toEqual(["triage-kept.starred"]);
    expect(registry.resolveScopeId("starred")).toBe("triage-kept.starred");
    expect(registry.directory).toBeUndefined();
    expect(registry.responders).toHaveLength(1);
    expect(registry.coverageGaps).toHaveLength(0);
    expect(unsubscribed).toBe(1);
    // The slot is free again: a replacement directory can register.
    expect(() =>
      registry.setDirectory({
        directory: { describeSystems: async () => [] },
        owner: kept,
      }),
    ).not.toThrow();
  });

  it("reports kind references no installed source declares", () => {
    const registry = createTriageRegistry();
    registry.addSource({
      source: {
        ...source("m"),
        kinds: [
          defineTriageIssueKind({
            plugin: { pluginId: "m" },
            id: "thing",
            label: "T",
            reason: "T",
            demotes: ["h.check"],
          }),
        ] as const,
      },
      owner: testPluginMetadata({ pluginId: "m" }),
    });
    expect(registry.danglingKinds()).toEqual([
      { kind: "m.thing", references: "h.check" },
    ]);
  });
});
