import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { sloAccess, sloResourceTypes } from "./access";
import { SLO_TIER_LABEL } from "./status-kind";

/**
 * "SLO missed": an objective's error budget is used up (availability below
 * the target over its window). Opens when a published budget evaluation is at
 * or below 0 %, recovers once a later one is above it again and stays so for
 * the recovery time (1 h by default, an error budget moves slowly).
 *
 * Read gate: the objective itself (`slo.slo` read, or a team grant on the
 * objective, which it inherits from its system).
 */
export const sloBreachProblem = defineProblemKind({
  plugin: pluginMetadata,
  id: "breach",
  label: SLO_TIER_LABEL.breaching,
  description: "An SLO used up its allowed downtime: availability is below its target.",
  icon: "Target",
  key: new Versioned({ version: 1, schema: z.object({ objectiveId: z.string(), systemId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    systemName: z.string(),
    /**
     * The health check the SLO measures, when it measures only one. Optional:
     * an SLO of the whole system has none, and neither do older problems.
     */
    checkName: z.string().optional(),
    /** Target availability in percent (e.g. 99.9). */
    target: z.number(),
    windowDays: z.number().int(),
    /** Error budget left, in percent of the window's budget (negative = overspent). */
    budgetRemainingPercent: z.number(),
    /**
     * Availability over the window when evaluated, in percent (e.g. 99.82).
     * Optional: problems opened before it was recorded carry none.
     */
    availability: z.number().optional(),
    /** When the budget was evaluated (ISO). */
    evaluatedAt: z.string(),
  }) }),
  gate: { by: "resource", resourceType: sloResourceTypes.slo, rule: sloAccess.slo.read },
  gateId: (key) => key.objectiveId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 60 * 60_000 },
});
