import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { createOutcomeRegistry } from "@checkstack/automation-backend/src/outcomes/outcome-registry";
import {
  createErrorBudgetBelowOutcome,
  registerSloOutcomes,
  type SloOutcomeDeps,
} from "./automation-outcomes";
import type { DefinedOutcome, StateOutcomeSpec } from "@checkstack/automation-backend-api";
import type { SloEntityState } from "./slo-entity";

function asState(outcome: DefinedOutcome): StateOutcomeSpec {
  if (outcome.shape !== "state") throw new Error("expected a state outcome");
  return outcome;
}

const state = (budget: number): SloEntityState => ({
  objectiveId: "obj-1",
  systemId: "sys-1",
  target: 99.9,
  budgetRemainingPercent: budget,
  currentStreak: 0,
  bestStreak: 0,
});

const deps: SloOutcomeDeps = {
  listObjectiveIdsBySystems: async (systemIds) =>
    new Map(
      systemIds
        .filter((id) => id !== "sys-none")
        .map((id) => [id, [`${id}-obj-a`, `${id}-obj-b`]]),
    ),
  getBudgetEvaluations: async () =>
    new Map([
      ["sys-1-obj-a", { budgetRemainingPercent: 80 }],
      ["sys-1-obj-b", { budgetRemainingPercent: 12 }],
    ]),
};

describe("slo outcomes", () => {
  it("anchors an objective to its system", () => {
    const outcome = createErrorBudgetBelowOutcome(deps);
    expect(outcome.anchor({ entityId: "obj-1", state: state(50) })).toEqual({
      systemIds: ["sys-1"],
    });
  });

  it("holds strictly below the percentage", () => {
    const outcome = asState(createErrorBudgetBelowOutcome(deps));
    expect(outcome.holds({ state: state(19.9), params: { percent: 20 } })).toBe(true);
    expect(outcome.holds({ state: state(20), params: { percent: 20 } })).toBe(false);
    expect(outcome.holds({ state: state(-5), params: { percent: 0 } })).toBe(true);
  });

  it("bounds the percentage to 0-100 and defaults it", () => {
    const schema = createErrorBudgetBelowOutcome(deps).params?.schema;
    expect(schema?.parse({})).toEqual({ percent: 25 });
    expect(schema?.safeParse({ percent: 101 }).success).toBe(false);
    expect(schema?.safeParse({ percent: -1 }).success).toBe(false);
  });

  it("lists the objectives of the target systems", async () => {
    const outcome = createErrorBudgetBelowOutcome(deps);
    expect(
      await outcome.instancesFor?.({ systemIds: ["sys-1", "sys-none"] }),
    ).toEqual(["sys-1-obj-a", "sys-1-obj-b"]);
  });

  it("a picked system is checked with its SLO that has the least left", async () => {
    const outcome = createErrorBudgetBelowOutcome(deps);
    expect(await outcome.latestInstanceFor({ systemId: "sys-1" })).toBe("sys-1-obj-b");
    expect(await outcome.latestInstanceFor({ systemId: "sys-none" })).toBeUndefined();
  });

  it("registers through the outcome extension point and survives validation", () => {
    const registry = createOutcomeRegistry();
    registerSloOutcomes({
      outcomes: {
        register: (spec) => registry.register(spec, testPluginMetadata({ pluginId: "slo" })),
      },
      deps,
    });
    expect(registry.validate({ knownEntityKinds: ["slo"] }).dropped).toEqual([]);
    expect(registry.getOutcomes().map((o) => o.qualifiedId)).toEqual([
      "slo.error_budget_below",
    ]);
  });
});
