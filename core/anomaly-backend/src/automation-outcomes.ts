/**
 * Automation outcome over the `anomaly` entity: "Anomaly detected" with its
 * condition "System has an active anomaly".
 *
 * An anomaly is anchored to its system and, for a per-environment anomaly, to
 * that environment slice, so environment targets scope it.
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
import {
  AnomalySeverityEnum,
  anomalyEntity,
  type AnomalyEntityState,
  type AnomalySeverity,
} from "./anomaly-entity";

/** Local outcome ids (qualified to `anomaly.<id>` on registration). */
export const ANOMALY_OUTCOME_IDS = {
  detected: "anomaly_detected",
} as const;

const ANOMALY_TARGET_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "environments",
  "teams",
];

const SEVERITY_RANK: Record<AnomalySeverity, number> = {
  suspicious: 0,
  confirmed: 1,
};

export const anomalyDetectedParamsSchema = z.object({
  minSeverity: AnomalySeverityEnum.default("confirmed").describe(
    "suspicious counts an anomaly from its first unusual run; confirmed only once it persisted for the confirmation window.",
  ),
});
export type AnomalyDetectedParams = z.infer<typeof anomalyDetectedParamsSchema>;

/** What the anomaly outcome reads beyond the entity state. */
export interface AnomalyOutcomeDeps {
  /** Active (open, unsuppressed) anomaly ids on the systems / slices. */
  listActiveAnomalyIdsForSystems(input: {
    systemIds: ReadonlyArray<string>;
    environmentIds?: ReadonlyArray<string>;
    excludeEnvironmentIds?: ReadonlyArray<string>;
  }): Promise<string[]>;
  /** The system's open anomaly, else its last one. Undefined when none. */
  latestAnomalyIdForSystem(input: {
    systemId: string;
    environmentId?: string;
  }): Promise<string | undefined>;
}

export function anchorAnomaly({
  state,
}: {
  state: AnomalyEntityState;
}): OutcomeAnchor {
  return state.environmentId === null
    ? { systemIds: [state.systemId] }
    : { systemIds: [state.systemId], environmentId: state.environmentId };
}

/** Whether the anomaly is active at or above the minimum severity. */
export function isActiveAnomaly({
  state,
  params,
}: {
  state: AnomalyEntityState;
  params: AnomalyDetectedParams;
}): boolean {
  return (
    state.active &&
    SEVERITY_RANK[state.severity] >= SEVERITY_RANK[params.minSeverity]
  );
}

export function createAnomalyDetectedOutcome(
  deps: AnomalyOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    entity: anomalyEntity,
    id: ANOMALY_OUTCOME_IDS.detected,
    shape: "state",
    domain: "anomalies",
    noun: "anomaly",
    targetDimensions: ANOMALY_TARGET_DIMENSIONS,
    label: "Anomaly detected",
    conditionLabel: "System has an active anomaly",
    description:
      "Runs when a health check result of a system is unusual. Ignored anomalies do not count.",
    keywords: ["spike", "drift", "outlier", "latency jump"],
    icon: "Activity",
    params: new Versioned({ version: 1, schema: anomalyDetectedParamsSchema }),
    anchor: ({ state }) => anchorAnomaly({ state }),
    holds: ({ state, params }) => isActiveAnomaly({ state, params }),
    instancesFor: (input) => deps.listActiveAnomalyIdsForSystems(input),
    latestInstanceFor: (input) => deps.latestAnomalyIdForSystem(input),
    // Read from the row itself: a suspicious-level outcome holds from the
    // first unusual run, a confirmed-level one from confirmation.
    heldSince: async ({ state, params }) => {
      if (!isActiveAnomaly({ state, params })) return;
      const since =
        params.minSeverity === "suspicious"
          ? state.startedAt
          : state.confirmedAt;
      return since ? new Date(since) : undefined;
    },
  });
}

/** Register the anomaly outcome through the automation outcome point. */
export function registerAnomalyOutcomes({
  outcomes,
  deps,
}: {
  outcomes: AutomationOutcomeExtensionPoint;
  deps: AnomalyOutcomeDeps;
}): void {
  outcomes.register(createAnomalyDetectedOutcome(deps));
}
