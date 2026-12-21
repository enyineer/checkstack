import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { createOutcomeRegistry } from "@checkstack/automation-backend/src/outcomes/outcome-registry";
import {
  anchorHealthEntity,
  createSystemBecomesDegradedOutcome,
  createSystemBecomesUnhealthyOutcome,
  createSystemRecoversOutcome,
  healthInstancesFor,
  registerHealthOutcomes,
  type HealthOutcomeDeps,
} from "./automation-outcomes";
import type { DefinedOutcome } from "@checkstack/automation-backend-api";
import type { HealthEntityState } from "./health-entity";

/** Narrow a registered outcome to its state shape (the health outcomes are all state outcomes). */
function asState(outcome: DefinedOutcome) {
  if (outcome.shape !== "state") throw new Error("expected a state outcome");
  return outcome;
}

const state = (status: HealthEntityState["status"]): HealthEntityState => ({
  status,
  healthyChecks: 0,
  totalChecks: 1,
});

function fakeDeps(input: {
  assignments?: Record<string, Array<string[] | null>>;
  memberships?: Record<string, string[]>;
  since?: Date | null;
} = {}): HealthOutcomeDeps & { environmentLookups: string[] } {
  const environmentLookups: string[] = [];
  return {
    environmentLookups,
    listEnabledAssignmentEnvironments: async (systemIds) => {
      const map = new Map<string, Array<string[] | null>>();
      for (const id of systemIds) {
        const selectors = input.assignments?.[id];
        if (selectors) map.set(id, selectors);
      }
      return map;
    },
    resolveSystemEnvironmentIds: async ({ systemId }) => {
      environmentLookups.push(systemId);
      return input.memberships?.[systemId] ?? [];
    },
    statusSince: async () => input.since ?? null,
  };
}

describe("health outcomes", () => {
  it("anchors the rollup id and the per-environment slice id", () => {
    expect(anchorHealthEntity({ entityId: "sys-1" })).toEqual({
      systemIds: ["sys-1"],
    });
    expect(anchorHealthEntity({ entityId: "sys-1::env-prod" })).toEqual({
      systemIds: ["sys-1"],
      environmentId: "env-prod",
    });
  });

  it("becomes unhealthy holds only for unhealthy unless includeDegraded", () => {
    const outcome = asState(createSystemBecomesUnhealthyOutcome(fakeDeps()));
    expect(
      outcome.holds({ state: state("unhealthy"), params: { includeDegraded: false } }),
    ).toBe(true);
    expect(
      outcome.holds({ state: state("degraded"), params: { includeDegraded: false } }),
    ).toBe(false);
    expect(
      outcome.holds({ state: state("degraded"), params: { includeDegraded: true } }),
    ).toBe(true);
    expect(
      outcome.holds({ state: state("healthy"), params: { includeDegraded: true } }),
    ).toBe(false);
    expect(
      outcome.holds({ state: state("unknown"), params: { includeDegraded: true } }),
    ).toBe(false);
  });

  it("defaults includeDegraded to false", () => {
    const outcome = asState(createSystemBecomesUnhealthyOutcome(fakeDeps()));
    expect(outcome.params?.schema.parse({})).toEqual({ includeDegraded: false });
  });

  it("degraded and recovers hold on their own status", () => {
    const degraded = asState(createSystemBecomesDegradedOutcome(fakeDeps()));
    const recovers = asState(createSystemRecoversOutcome(fakeDeps()));
    expect(degraded.holds({ state: state("degraded"), params: undefined })).toBe(true);
    expect(degraded.holds({ state: state("unhealthy"), params: undefined })).toBe(false);
    expect(recovers.holds({ state: state("healthy"), params: undefined })).toBe(true);
    expect(recovers.holds({ state: state("unknown"), params: undefined })).toBe(false);
  });

  it("heldSince reads the status transition only while the outcome holds", async () => {
    const since = new Date("2026-12-01T10:00:00Z");
    const outcome = asState(createSystemBecomesUnhealthyOutcome(fakeDeps({ since })));
    expect(
      await outcome.heldSince?.({
        entityId: "sys-1",
        state: state("unhealthy"),
        params: { includeDegraded: false },
      }),
    ).toEqual(since);
    expect(
      await outcome.heldSince?.({
        entityId: "sys-1",
        state: state("healthy"),
        params: { includeDegraded: false },
      }),
    ).toBeUndefined();
    const never = asState(createSystemRecoversOutcome(fakeDeps({ since: null })));
    expect(
      await never.heldSince?.({
        entityId: "sys-1",
        state: state("healthy"),
        params: undefined,
      }),
    ).toBeUndefined();
  });

  describe("instancesFor", () => {
    const deps = () =>
      fakeDeps({
        assignments: {
          "sys-a": [null],
          "sys-b": [["env-prod"]],
          "sys-envless": [[]],
        },
        memberships: {
          "sys-a": ["env-prod", "env-stage"],
          "sys-b": ["env-prod", "env-stage"],
          "sys-envless": ["env-prod"],
        },
      });

    it("returns rollup ids of systems with a health entity when unscoped", async () => {
      const d = deps();
      expect(
        await healthInstancesFor({
          deps: d,
          systemIds: ["sys-a", "sys-none", "sys-envless"],
        }),
      ).toEqual(["sys-a", "sys-envless"]);
      expect(d.environmentLookups).toEqual([]);
    });

    it("returns the environment slices the checks run in", async () => {
      expect(
        await healthInstancesFor({
          deps: deps(),
          systemIds: ["sys-a", "sys-b", "sys-envless"],
          environmentIds: ["env-stage"],
        }),
      ).toEqual(["sys-a::env-stage"]);
    });

    it("drops excluded slices and keeps env-less systems", async () => {
      expect(
        await healthInstancesFor({
          deps: deps(),
          systemIds: ["sys-a", "sys-b", "sys-envless"],
          excludeEnvironmentIds: ["env-stage"],
        }),
      ).toEqual(["sys-a::env-prod", "sys-b::env-prod", "sys-envless"]);
    });

    it("returns nothing for an empty target", async () => {
      expect(await healthInstancesFor({ deps: deps(), systemIds: [] })).toEqual(
        [],
      );
    });
  });

  it("registers through the outcome extension point and survives validation", () => {
    const registry = createOutcomeRegistry();
    registerHealthOutcomes({
      outcomes: {
        register: (spec) => registry.register(spec, testPluginMetadata({ pluginId: "healthcheck" })),
      },
      deps: fakeDeps(),
    });
    expect(registry.validate({ knownEntityKinds: ["health"] }).dropped).toEqual(
      [],
    );
    const outcomes = registry.getOutcomes();
    expect(outcomes.map((o) => o.qualifiedId).toSorted()).toEqual([
      "healthcheck.system_becomes_degraded",
      "healthcheck.system_becomes_unhealthy",
      "healthcheck.system_recovers",
    ]);
    for (const outcome of outcomes) {
      expect(outcome.shape).toBe("state");
      expect(outcome.targetDimensions).toEqual([
        "systems",
        "groups",
        "environments",
        "teams",
      ]);
    }
  });
});
