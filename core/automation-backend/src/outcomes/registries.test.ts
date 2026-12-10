import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { definePluginMetadata } from "@checkstack/common";
import { createOutcomeRegistry } from "./outcome-registry";
import { createTargetProviderRegistry } from "./target-registry";
import { createFakeProvider } from "./fake-target-providers";
import type { StateOutcomeSpec } from "./outcome-types";
import { entityKind } from "@checkstack/common";

const healthPlugin = definePluginMetadata({ pluginId: "healthcheck" });
const otherPlugin = definePluginMetadata({ pluginId: "other" });

const unhealthy = (
  overrides: Partial<StateOutcomeSpec<{ status: string }, { includeDegraded: boolean }>> = {},
): StateOutcomeSpec<{ status: string }, { includeDegraded: boolean }> => ({
  id: "system_becomes_unhealthy",
  shape: "state",
  domain: "health",
  label: "System becomes unhealthy",
  conditionLabel: "System is unhealthy",
  entityKind: entityKind("health"),
  targetDimensions: ["systems", "groups", "environments", "teams"],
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

  it("throws on a duplicate, a bad id or bad dimensions", () => {
    const registry = createOutcomeRegistry();
    registry.register(unhealthy(), healthPlugin);
    expect(() => registry.register(unhealthy(), healthPlugin)).toThrow(
      /already registered/,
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
    registry.register(groups, definePluginMetadata({ pluginId: "catalog" }));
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
    registry.register(make(), definePluginMetadata({ pluginId: "catalog" }));
    expect(() =>
      registry.register(make(), definePluginMetadata({ pluginId: "other" })),
    ).toThrow(/already has a provider from catalog/);
  });
});
