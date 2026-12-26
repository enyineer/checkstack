import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { createOutcomeRegistry } from "@checkstack/automation-backend/src/outcomes/outcome-registry";
import type {
  DefinedOutcome,
  EventOutcomeSpec,
  StateOutcomeSpec,
} from "@checkstack/automation-backend-api";
import type { EntityChanged } from "@checkstack/automation-common";
import {
  createIncidentOpenOutcome,
  createIncidentOpenedOutcome,
  createIncidentResolvedOutcome,
  registerIncidentOutcomes,
  type IncidentOutcomeDeps,
} from "./automation-outcomes";
import type { IncidentEntityState } from "./incident-entity";

const state = (
  overrides: Partial<IncidentEntityState> = {},
): IncidentEntityState => ({
  status: "investigating",
  severity: "major",
  systemIds: ["sys-1", "sys-2"],
  ...overrides,
});

const change = (
  prev: Record<string, unknown> | null,
  next: Record<string, unknown> | null,
): EntityChanged => ({
  kind: "incident",
  id: "inc-1",
  prev,
  next,
  delta: next ?? {},
  changedFields: Object.keys(next ?? {}),
  actor: { type: "system", id: "system" },
  occurredAt: new Date().toISOString(),
});

function asState(outcome: DefinedOutcome): StateOutcomeSpec {
  if (outcome.shape !== "state") throw new Error("expected a state outcome");
  return outcome;
}

function asEvent(outcome: DefinedOutcome): EventOutcomeSpec {
  if (outcome.shape !== "event") throw new Error("expected an event outcome");
  return outcome;
}

function fakeDeps(since?: Date): IncidentOutcomeDeps & { asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    listOpenIncidentIdsForSystems: async (systemIds) => {
      asked.push([...systemIds]);
      return systemIds.includes("sys-1") ? ["inc-1"] : [];
    },
    latestIncidentIdForSystem: async ({ systemId, resolvedOnly }) =>
      systemId === "sys-1" ? (resolvedOnly ? undefined : "inc-new") : undefined,
    openAtSeveritySince: async () => since,
  };
}

describe("incident outcomes", () => {
  it("anchors an incident to every affected system", () => {
    const outcome = createIncidentOpenedOutcome(fakeDeps());
    expect(outcome.anchor({ entityId: "inc-1", state: state() })).toEqual({
      systemIds: ["sys-1", "sys-2"],
    });
  });

  it("incident opened matches only a create at or above the severity", () => {
    const outcome = asEvent(createIncidentOpenedOutcome(fakeDeps()));
    const created = change(null, state({ severity: "major" }));
    expect(outcome.matches({ changed: created, params: { minSeverity: "minor" } })).toBe(true);
    expect(outcome.matches({ changed: created, params: { minSeverity: "major" } })).toBe(true);
    expect(outcome.matches({ changed: created, params: { minSeverity: "critical" } })).toBe(false);
    const update = change(state(), state({ status: "fixing" }));
    expect(outcome.matches({ changed: update, params: { minSeverity: "minor" } })).toBe(false);
    const createdResolved = change(null, state({ status: "resolved" }));
    expect(
      outcome.matches({ changed: createdResolved, params: { minSeverity: "minor" } }),
    ).toBe(false);
    expect(outcome.params?.schema.parse({})).toEqual({ minSeverity: "minor" });
  });

  it("incident is open holds while unresolved at the severity", () => {
    const outcome = asState(createIncidentOpenOutcome(fakeDeps()));
    expect(outcome.holds({ state: state(), params: { minSeverity: "major" } })).toBe(true);
    expect(
      outcome.holds({ state: state({ severity: "minor" }), params: { minSeverity: "major" } }),
    ).toBe(false);
    expect(
      outcome.holds({ state: state({ status: "resolved" }), params: { minSeverity: "minor" } }),
    ).toBe(false);
    expect(outcome.conditionLabel).toBe("System has an open incident");
    expect(outcome.conditionOnly).toBe(true);
  });

  it("incident is open lists the open incidents on the target systems", async () => {
    const deps = fakeDeps();
    const outcome = asState(createIncidentOpenOutcome(deps));
    expect(await outcome.instancesFor?.({ systemIds: ["sys-1", "sys-9"] })).toEqual([
      "inc-1",
    ]);
    expect(deps.asked).toEqual([["sys-1", "sys-9"]]);
  });

  it("a picked system is checked with an incident, never with its own id", async () => {
    const deps = fakeDeps();
    for (const outcome of [
      createIncidentOpenedOutcome(deps),
      createIncidentOpenOutcome(deps),
      createIncidentResolvedOutcome(deps),
    ]) {
      expect(await outcome.latestInstanceFor({ systemId: "sys-1" })).toBe("inc-new");
      expect(await outcome.latestInstanceFor({ systemId: "sys-2" })).toBeUndefined();
    }
    const resolved = createIncidentResolvedOutcome({
      ...deps,
      latestIncidentIdForSystem: async ({ resolvedOnly }) =>
        resolvedOnly ? "inc-resolved" : "inc-new",
    });
    expect(await resolved.latestInstanceFor({ systemId: "sys-1" })).toBe("inc-resolved");
  });

  it("heldSince is the open-at-severity time only while it holds", async () => {
    const since = new Date("2026-12-01T00:00:00Z");
    const outcome = asState(createIncidentOpenOutcome(fakeDeps(since)));
    expect(
      await outcome.heldSince?.({
        entityId: "inc-1",
        state: state(),
        params: { minSeverity: "minor" },
      }),
    ).toEqual(since);
    expect(
      await outcome.heldSince?.({
        entityId: "inc-1",
        state: state({ status: "resolved" }),
        params: { minSeverity: "minor" },
      }),
    ).toBeUndefined();
  });

  it("incident resolved holds on the resolved status", () => {
    const outcome = asState(createIncidentResolvedOutcome(fakeDeps()));
    expect(outcome.holds({ state: state({ status: "resolved" }), params: undefined })).toBe(true);
    expect(outcome.holds({ state: state(), params: undefined })).toBe(false);
  });

  it("registers through the outcome extension point and survives validation", () => {
    const registry = createOutcomeRegistry();
    registerIncidentOutcomes({
      outcomes: {
        register: (spec) => registry.register(spec, testPluginMetadata({ pluginId: "incident" })),
      },
      deps: fakeDeps(),
    });
    expect(registry.validate({ knownEntityKinds: ["incident"] }).dropped).toEqual([]);
    expect(registry.getOutcomes().map((o) => o.qualifiedId).toSorted()).toEqual([
      "incident.incident_open",
      "incident.incident_opened",
      "incident.incident_resolved",
    ]);
    const open = registry.getOutcome("incident.incident_open");
    expect(open?.shape === "state" && open.conditionOnly).toBe(true);
  });
});
