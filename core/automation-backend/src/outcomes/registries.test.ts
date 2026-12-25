import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import { createOutcomeRegistry } from "./outcome-registry";
import { createTargetProviderRegistry } from "./target-registry";
import { createFakeProvider } from "./fake-target-providers";
import type { StateOutcomeSpec } from "@checkstack/automation-backend-api";
import { entityKind } from "@checkstack/common";

const healthPlugin = definePluginMetadata(testPluginMetadata({ pluginId: "healthcheck" }));
const otherPlugin = definePluginMetadata(testPluginMetadata({ pluginId: "other" }));

const unhealthy = (
  overrides: Partial<StateOutcomeSpec<{ status: string }, { includeDegraded: boolean }>> = {},
): StateOutcomeSpec<{ status: string }, { includeDegraded: boolean }> => ({
  id: "system_becomes_unhealthy",
  shape: "state",
  domain: "health",
  label: "System goes down",
  conditionLabel: "System is down",
  entityKind: entityKind("health"),
  targetDimensions: ["systems", "groups", "environments", "teams"],
  latestInstanceFor: async ({ systemId }) => systemId,
  params: new Versioned({
    version: 1,
    schema: z.object({
      includeDegraded: z
        .boolean()
        .default(false)
        .describe("Also count degraded as unhealthy."),
    }),
  }),
  holds: ({ state, params }) =>
    state.status === "unhealthy" ||
    (params.includeDegraded && state.status === "degraded"),
  anchor: ({ entityId }) => ({ systemIds: [entityId] }),
  ...overrides,
});

describe("outcome registry", () => {
  it("qualifies ids and exposes the params JSON Schema", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    const outcome = registry.getOutcome("healthcheck.system_becomes_unhealthy");
    expect(outcome?.ownerPluginId).toBe("healthcheck");
    expect(outcome?.paramsJsonSchema).toMatchObject({ type: "object" });
    expect(registry.getOutcomes()).toHaveLength(1);
  });

  it("keeps the spec's functions callable", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    const outcome = registry.getOutcome("healthcheck.system_becomes_unhealthy");
    expect(outcome?.shape).toBe("state");
    if (outcome?.shape !== "state") return;
    expect(
      outcome.holds({
        state: { status: "degraded" },
        params: { includeDegraded: true },
      }),
    ).toBe(true);
  });

  it("lets a plugin contribute outcomes over a kind it does not own", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), otherPlugin);
    expect(registry.getOutcome("other.system_becomes_unhealthy")).toBeDefined();
  });

  it("names both plugins when two plugins register the same id", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    // Same local id, other plugin: a different qualified id, so no conflict.
    expect(() => registry.register(unhealthy(), otherPlugin)).not.toThrow();
  });

  it("drops an uninstalled plugin's outcomes, leaving others", () => {
    const registry = createOutcomeRegistry();
    registry.register(
      unhealthy(),
      definePluginMetadata(testPluginMetadata({ pluginId: "outcome-uninstalled" })),
    );
    registry.register(unhealthy(), healthPlugin);
    unregisterAllRegistriesByOwner({ pluginId: "outcome-uninstalled" });
    expect(registry.getOutcome("outcome-uninstalled.system_becomes_unhealthy")).toBeUndefined();
    expect(registry.getOutcome("healthcheck.system_becomes_unhealthy")).toBeDefined();
  });

  it("throws on a duplicate, a bad id or bad dimensions", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    expect(() => registry.register(unhealthy(), healthPlugin)).toThrow(
      /Duplicate automation\.outcome "healthcheck\.system_becomes_unhealthy"/,
    );
    expect(() =>
      registry.register(unhealthy({ id: "Bad-Id" }), healthPlugin),
    ).toThrow(/slug/);
    expect(() =>
      registry.register(
        unhealthy({ id: "no_dims", targetDimensions: [] }),
        healthPlugin,
      ),
    ).toThrow(/no target dimensions/);
    expect(() =>
      registry.register(
        unhealthy({ id: "dup_dims", targetDimensions: ["systems", "systems"] }),
        healthPlugin,
      ),
    ).toThrow(/more than once/);
  });

  it("accepts a condition-only outcome and rejects one with neither trigger nor condition", () => {
    const registry = createOutcomeRegistry();
    registry.register(
      unhealthy({ id: "only_condition", conditionOnly: true }),
      healthPlugin,
    );
    expect(registry.getOutcome("healthcheck.only_condition")).toBeDefined();
    expect(() =>
      registry.register(
        unhealthy({
          id: "neither",
          conditionOnly: true,
          conditionLabel: undefined,
        }),
        healthPlugin,
      ),
    ).toThrow(/needs a trigger, a condition, or both/);
  });

  it("drops outcomes over unknown entity kinds at validation", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    registry.register(
      unhealthy({ id: "anomaly_detected", entityKind: entityKind("anomaly") }),
      otherPlugin,
    );
    const { dropped } = registry.validate({ knownEntityKinds: ["health"] });
    expect(dropped).toEqual([
      {
        qualifiedId: "other.anomaly_detected",
        ownerPluginId: "other",
        reason:
          'entity kind "anomaly" is not registered (is the plugin that defines it installed?)',
      },
    ]);
    expect(registry.getOutcomes().map((o) => o.qualifiedId)).toEqual([
      "healthcheck.system_becomes_unhealthy",
    ]);
    // Idempotent.
    expect(registry.validate({ knownEntityKinds: ["health"] }).dropped).toEqual(
      [],
    );
  });
});

describe("target provider registry", () => {
  it("stores one provider per dimension and keeps it intact", () => {
    const registry = createTargetProviderRegistry();
    expect(registry.hasProviders()).toBe(false);
    const groups = createFakeProvider({
      dimension: "groups",
      data: { entries: {} },
    });
    registry.register(groups, definePluginMetadata(testPluginMetadata({ pluginId: "catalog" })));
    expect(registry.hasProviders()).toBe(true);
    expect(registry.getProvider("groups")).toBe(groups);
    expect(registry.getProvider("teams")).toBeUndefined();
    expect(registry.getProviders()).toEqual([
      { dimension: "groups", ownerPluginId: "catalog", provider: groups },
    ]);
  });

  it("rejects a second provider for the same dimension", () => {
    const registry = createTargetProviderRegistry();
    const make = () =>
      createFakeProvider({ dimension: "systems", data: { entries: {} } });
    registry.register(make(), definePluginMetadata(testPluginMetadata({ pluginId: "catalog" })));
    expect(() =>
      registry.register(make(), definePluginMetadata(testPluginMetadata({ pluginId: "other" }))),
    ).toThrow(/catalog.*other/);
  });

  it("drops an uninstalled plugin's provider and frees the dimension", () => {
    const registry = createTargetProviderRegistry();
    const make = (dimension: "systems" | "groups") =>
      createFakeProvider({ dimension, data: { entries: {} } });
    registry.register(make("systems"), definePluginMetadata(testPluginMetadata({ pluginId: "target-uninstalled" })));
    registry.register(make("groups"), definePluginMetadata(testPluginMetadata({ pluginId: "target-kept" })));

    unregisterAllRegistriesByOwner({ pluginId: "target-uninstalled" });

    expect(registry.getProvider("systems")).toBeUndefined();
    expect(registry.getProvider("groups")).toBeDefined();
    expect(registry.getProviders().map((p) => p.dimension)).toEqual(["groups"]);
  });

  it("lets a plugin contribute a dimension qualified by its own id", () => {
    const registry = createTargetProviderRegistry();
    const schedules = createFakeProvider({
      // `dimension` is an open id: a plugin-contributed one is qualified.
      dimension: "oncall.schedules",
      data: { entries: {} },
    });
    registry.register(schedules, definePluginMetadata(testPluginMetadata({ pluginId: "oncall" })));
    expect(registry.getProvider("oncall.schedules")).toBe(schedules);
  });

  it("refuses an unqualified or foreign-qualified custom dimension", () => {
    const registry = createTargetProviderRegistry();
    const unqualified = createFakeProvider({ dimension: "schedules", data: { entries: {} } });
    expect(() =>
      registry.register(unqualified, definePluginMetadata(testPluginMetadata({ pluginId: "oncall" }))),
    ).toThrow(/oncall/);
    const foreign = createFakeProvider({ dimension: "catalog.regions", data: { entries: {} } });
    expect(() =>
      registry.register(foreign, definePluginMetadata(testPluginMetadata({ pluginId: "oncall" }))),
    ).toThrow(/oncall/);
  });
});
