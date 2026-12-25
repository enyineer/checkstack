/**
 * Automation outcome over the `slo` entity: "SLO has less than X% downtime left"
 * with its condition "SLO has less than X% downtime left".
 *
 * An objective is anchored to its system. The `slo` entity is mutated
 * wherever the budget is recalculated (downtime opened / closed / split, the
 * daily snapshot), so a crossing is detected on the next such write rather
 * than by polling. Objectives are not per environment, so the outcome accepts
 * no environment dimension.
 *
 * Outcome ids are persisted (stored automations name them): never rename or
 * remove one.
 */
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  defineOutcome,
  type AutomationOutcomeExtensionPoint,
  type DefinedOutcome,
  type OutcomeAnchor,
} from "@checkstack/automation-backend-api";
import { type TargetDimension } from "@checkstack/automation-common";
import { sloEntity, type SloEntityState } from "./slo-entity";

/** Local outcome ids (qualified to `slo.<id>` on registration). */
export const SLO_OUTCOME_IDS = {
  errorBudgetBelow: "error_budget_below",
} as const;

const SLO_TARGET_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "teams",
];

export const errorBudgetBelowParamsSchema = z.object({
  percent: z
    .number()
    .min(0)
    .max(100)
    .default(25)
    .describe("Remaining error budget, in percent, the outcome triggers below."),
});
export type ErrorBudgetBelowParams = z.infer<
  typeof errorBudgetBelowParamsSchema
>;

/** What the SLO outcome reads beyond the entity state. */
export interface SloOutcomeDeps {
  /** Objective ids per system; systems without one are absent. */
  listObjectiveIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>>;
  /** The last published budget of each objective; unpublished ones are absent. */
  getBudgetEvaluations(
    objectiveIds: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, { budgetRemainingPercent: number }>>;
}

export function anchorSloObjective({
  state,
}: {
  state: SloEntityState;
}): OutcomeAnchor {
  return { systemIds: [state.systemId] };
}

/** Whether the remaining budget is strictly below the threshold. */
export function isBudgetBelow({
  state,
  params,
}: {
  state: SloEntityState;
  params: ErrorBudgetBelowParams;
}): boolean {
  return state.budgetRemainingPercent < params.percent;
}

export function createErrorBudgetBelowOutcome(
  deps: SloOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    entity: sloEntity,
    id: SLO_OUTCOME_IDS.errorBudgetBelow,
    shape: "state",
    domain: "slo",
    noun: "SLO",
    targetDimensions: SLO_TARGET_DIMENSIONS,
    label: "SLO has less than X% downtime left",
    conditionLabel: "SLO has less than X% downtime left",
    description:
      "Fires when less than a share of the downtime an SLO allows is left. Checked on every outage and at least every 5 minutes while one is going on.",
    keywords: ["error budget", "budget burn", "reliability target at risk", "SLO breach"],
    icon: "Gauge",
    params: new Versioned({ version: 1, schema: errorBudgetBelowParamsSchema }),
    anchor: ({ state }) => anchorSloObjective({ state }),
    holds: ({ state, params }) => isBudgetBelow({ state, params }),
    instancesFor: async ({ systemIds }) => {
      const bySystem = await deps.listObjectiveIdsBySystems([...systemIds]);
      return [...bySystem.values()].flat();
    },
    // Of several SLOs, the one with the least downtime left would fire first.
    latestInstanceFor: async ({ systemId }) => {
      const bySystem = await deps.listObjectiveIdsBySystems([systemId]);
      const ids = bySystem.get(systemId) ?? [];
      const budgets = await deps.getBudgetEvaluations(ids);
      const left = (id: string) =>
        budgets.get(id)?.budgetRemainingPercent ?? Number.POSITIVE_INFINITY;
      return ids.toSorted((a, b) => (left(a) < left(b) ? -1 : left(a) > left(b) ? 1 : 0))[0];
    },
  });
}

/** Register the SLO outcome through the automation outcome point. */
export function registerSloOutcomes({
  outcomes,
  deps,
}: {
  outcomes: AutomationOutcomeExtensionPoint;
  deps: SloOutcomeDeps;
}): void {
  outcomes.register(createErrorBudgetBelowOutcome(deps));
}
