import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { createOutcomeRegistry } from "@checkstack/automation-backend/src/outcomes/outcome-registry";
import {
  createMaintenanceEndsOutcome,
  createMaintenanceStartsOutcome,
  registerMaintenanceOutcomes,
  type MaintenanceOutcomeDeps,
} from "./automation-outcomes";
import type { DefinedOutcome, StateOutcomeSpec } from "@checkstack/automation-backend-api";
import type { MaintenanceEntityState } from "./entity";

function asState(outcome: DefinedOutcome): StateOutcomeSpec {
  if (outcome.shape !== "state") throw new Error("expected a state outcome");
  return outcome;
}

const state = (
  overrides: Partial<MaintenanceEntityState> = {},
): MaintenanceEntityState => ({
  status: "in_progress",
  systemIds: ["sys-1"],
  startAt: "2026-12-01T08:00:00.000Z",
  endAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

function fakeDeps(since: Date | null = null): MaintenanceOutcomeDeps {
  return {
    listInProgressMaintenanceIdsForSystems: async (systemIds) =>
      systemIds.includes("sys-1") ? ["mnt-1"] : [],
    latestMaintenanceIdForSystem: async ({ systemId, endedOnly }) =>
      systemId === "sys-1" ? (endedOnly ? "mnt-ended" : "mnt-latest") : undefined,
    statusSince: async () => since,
  };
}

describe("maintenance outcomes", () => {
  it("anchors a window to the systems it covers", () => {
    const outcome = asState(createMaintenanceStartsOutcome(fakeDeps()));
    expect(
      outcome.anchor({ entityId: "mnt-1", state: state({ systemIds: ["a", "b"] }) }),
    ).toEqual({ systemIds: ["a", "b"] });
  });

  it("starts holds while in progress, ends holds once completed", () => {
    const starts = asState(createMaintenanceStartsOutcome(fakeDeps()));
    const ends = asState(createMaintenanceEndsOutcome(fakeDeps()));
    expect(starts.holds({ state: state(), params: undefined })).toBe(true);
    expect(starts.holds({ state: state({ status: "scheduled" }), params: undefined })).toBe(false);
    expect(ends.holds({ state: state({ status: "completed" }), params: undefined })).toBe(true);
    expect(ends.holds({ state: state({ status: "cancelled" }), params: undefined })).toBe(false);
    expect(starts.conditionLabel).toBe("System is in maintenance");
  });

  it("lists in-progress windows on the target systems", async () => {
    const outcome = asState(createMaintenanceStartsOutcome(fakeDeps()));
    expect(await outcome.instancesFor?.({ systemIds: ["sys-1"] })).toEqual(["mnt-1"]);
    expect(await outcome.instancesFor?.({ systemIds: ["sys-2"] })).toEqual([]);
  });

  it("a picked system is checked with a window, never with its own id", async () => {
    const starts = createMaintenanceStartsOutcome(fakeDeps());
    const ends = createMaintenanceEndsOutcome(fakeDeps());
    expect(await starts.latestInstanceFor({ systemId: "sys-1" })).toBe("mnt-latest");
    expect(await ends.latestInstanceFor({ systemId: "sys-1" })).toBe("mnt-ended");
    expect(await ends.latestInstanceFor({ systemId: "sys-2" })).toBeUndefined();
  });

  it("heldSince uses the status transition, else the window start", async () => {
    const since = new Date("2026-12-01T08:01:00Z");
    const withTransition = asState(createMaintenanceStartsOutcome(fakeDeps(since)));
    expect(
      await withTransition.heldSince?.({ entityId: "mnt-1", state: state(), params: undefined }),
    ).toEqual(since);
    const withoutTransition = asState(createMaintenanceStartsOutcome(fakeDeps(null)));
    expect(
      await withoutTransition.heldSince?.({ entityId: "mnt-1", state: state(), params: undefined }),
    ).toEqual(new Date("2026-12-01T08:00:00.000Z"));
    expect(
      await withoutTransition.heldSince?.({
        entityId: "mnt-1",
        state: state({ status: "completed" }),
        params: undefined,
      }),
    ).toBeUndefined();
  });

  it("registers through the outcome extension point and survives validation", () => {
    const registry = createOutcomeRegistry();
    registerMaintenanceOutcomes({
      outcomes: {
        register: (spec) => registry.register(spec, testPluginMetadata({ pluginId: "maintenance" })),
      },
      deps: fakeDeps(),
    });
    expect(registry.validate({ knownEntityKinds: ["maintenance"] }).dropped).toEqual([]);
    expect(registry.getOutcomes().map((o) => o.qualifiedId).toSorted()).toEqual([
      "maintenance.maintenance_ends",
      "maintenance.maintenance_starts",
    ]);
  });
});
