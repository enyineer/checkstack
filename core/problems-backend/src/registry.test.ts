import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { z } from "zod";
import { migrationChain, Versioned } from "@checkstack/common";
import {
  defineProblemKind,
  defineProblemLinkType,
} from "@checkstack/problems-common";
import {
  fixtureHealthKind,
  fixtureSatelliteKind,
  fixtureSystemRead,
  fixtureSystemType,
} from "@checkstack/problems-common/testing";
import { createProblemsRegistry } from "./registry";

const gate = {
  by: "resource",
  resourceType: fixtureSystemType,
  rule: fixtureSystemRead,
} as const;

describe("problems registry", () => {
  it("gives the gate of a problem, and none for a kind or key it does not know", () => {
    const registry = createProblemsRegistry();
    registry.addKind({ kind: fixtureHealthKind, pluginId: "fakehealth", registration: {} });
    const kindId = fixtureHealthKind.id;
    const key = { systemId: "sys-1", environmentId: null };
    expect(registry.gateOf({ kindId, key })).toEqual({ gate, gateId: "sys-1" });
    expect(registry.gateOf({ kindId, key: { host: "a" } })).toBeUndefined();
    expect(registry.gateOf({ kindId: "gone.kind", key })).toBeUndefined();
  });

  it("rejects a kind registered into another plugin's namespace (spoof check)", () => {
    const registry = createProblemsRegistry();
    expect(() =>
      registry.addKind({
        kind: fixtureHealthKind,
        pluginId: "intruder",
        registration: {},
      }),
    ).toThrow(/intruder.*fakehealth/);
    expect(registry.kinds()).toHaveLength(0);
  });

  it("throws on a duplicate kind, naming the plugin", () => {
    const registry = createProblemsRegistry();
    registry.addKind({
      kind: fixtureHealthKind,
      pluginId: "fakehealth",
      registration: {},
    });
    expect(() =>
      registry.addKind({
        kind: fixtureHealthKind,
        pluginId: "fakehealth",
        registration: {},
      }),
    ).toThrow(/Duplicate problems\.kind "fakehealth\.system-health"/);
  });

  it("rejects a link type outside the contributor's namespace and a duplicate", () => {
    const registry = createProblemsRegistry();
    const linkType = defineProblemLinkType({
      plugin: { pluginId: "linkowner" },
      id: "thing",
      label: "Thing",
      gate,
    });
    expect(() =>
      registry.addLinkType({
        linkType,
        pluginId: "intruder",
        registration: {},
      }),
    ).toThrow(/intruder.*linkowner/);
    registry.addLinkType({ linkType, pluginId: "linkowner", registration: {} });
    expect(() =>
      registry.addLinkType({
        linkType,
        pluginId: "linkowner",
        registration: {},
      }),
    ).toThrow(/Duplicate problems\.linkType "linkowner\.thing"/);
  });

  it("throws on a duplicate mute source", () => {
    const registry = createProblemsRegistry();
    const source = { id: "window", noun: "maintenance window", mutedFor: async () => null };
    expect(registry.addMuteSource({ source, pluginId: "maint" })).toBe(
      "maint.window",
    );
    expect(() => registry.addMuteSource({ source, pluginId: "maint" })).toThrow(
      /Duplicate problems\.muteSource "maint\.window"/,
    );
  });

  it("removes an uninstalled plugin's kinds, link types and mute sources", () => {
    const registry = createProblemsRegistry();
    registry.addKind({
      kind: fixtureHealthKind,
      pluginId: "fakehealth",
      registration: {},
    });
    registry.addKind({
      kind: fixtureSatelliteKind,
      pluginId: fixtureSatelliteKind.ownerPluginId,
      registration: {},
    });
    const linkType = defineProblemLinkType({
      plugin: { pluginId: "fakehealth" },
      id: "thing",
      label: "Thing",
      gate,
    });
    registry.addLinkType({
      linkType,
      pluginId: "fakehealth",
      registration: {},
    });
    registry.addMuteSource({
      source: { id: "window", noun: "Test noun", mutedFor: async () => null },
      pluginId: "fakehealth",
    });

    unregisterAllRegistriesByOwner({ pluginId: "fakehealth" });

    expect(registry.kind("fakehealth.system-health")).toBeUndefined();
    expect(registry.kind(fixtureSatelliteKind.id)).toBeDefined();
    expect(registry.linkTypes()).toHaveLength(0);
    expect(registry.muteSources()).toHaveLength(0);
  });

  it("hands notify the stored key and evidence migrated from the version they were written at", async () => {
    const kind = defineProblemKind({
      plugin: { pluginId: "fakehealth" },
      id: "evolving",
      label: "Evolving",
      description: "A kind whose evidence gained a field.",
      icon: "X",
      key: new Versioned({
        version: 1,
        schema: z.object({ systemId: z.string() }),
      }),
      evidence: new Versioned({
        version: 2,
        schema: z.object({ failing: z.number(), unit: z.string() }),
        migrations: migrationChain<{ failing: number }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "add unit",
          migrate: ({ failing }) => ({ failing, unit: "checks" }),
        }),
      }),
      gate,
      gateId: (key) => key.systemId,
      recovery: { defaultMs: 0 },
    });
    const registry = createProblemsRegistry();
    const seen: unknown[] = [];
    registry.addKind({
      kind,
      pluginId: "fakehealth",
      registration: {
        notify: async ({ problem }) => {
          seen.push(problem.evidenceLatest, problem.evidenceAtClose);
        },
      },
    });
    await registry.kind(kind.id)!.notify!({
      message: "opened",
      idempotencyKey: "k",
      flapSummary: null,
      defaultFollowerUserIds: [],
      problem: {
        id: "p1",
        kindId: kind.id,
        key: { systemId: "s1" },
        keyVersion: 1,
        evidenceVersion: 1,
        story: { headline: { key: "problems.story.default-headline", default: "x" }, findings: [], links: [] },
        title: "t",
        summary: null,
        severity: "error",
        state: "open",
        systemId: "s1",
        environmentId: null,
        openedAt: new Date(0),
        closedAt: null,
        flapCount: 0,
        flapStartedAt: null,
        occurrence: 1,
        evidenceAtOpen: { failing: 2 },
        evidenceLatest: { failing: 3 },
        evidenceAtClose: null,
        href: "/problems/p1",
      },
    });
    expect(seen).toEqual([{ failing: 3, unit: "checks" }, null]);
  });
});
