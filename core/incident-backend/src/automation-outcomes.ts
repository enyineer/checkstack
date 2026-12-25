/**
 * Automation outcomes over the `incident` entity: "Incident opened" (event
 * trigger), "Incident resolved" (trigger), and the condition-only "System has
 * an open incident" (no trigger: "Incident opened" covers that edge).
 *
 * An incident is anchored to every system it affects (`state.systemIds`), so
 * a target matches an incident when any of its systems is in the target.
 * Incidents are not per environment, so the outcomes accept no environment
 * dimension.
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
  type EntityChangeOf,
  type OutcomeAnchor,
} from "@checkstack/automation-backend-api";
import { type TargetDimension } from "@checkstack/automation-common";
import {
  IncidentSeverityEnum,
  type IncidentSeverity,
} from "@checkstack/incident-common";
import { incidentEntity, type IncidentEntityState } from "./incident-entity";

/** Local outcome ids (qualified to `incident.<id>` on registration). */
export const INCIDENT_OUTCOME_IDS = {
  opened: "incident_opened",
  open: "incident_open",
  resolved: "incident_resolved",
} as const;

const INCIDENT_TARGET_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "teams",
];

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  minor: 0,
  major: 1,
  critical: 2,
};

/** Params shared by the incident outcomes that filter on severity. */
export const incidentSeverityParamsSchema = z.object({
  minSeverity: IncidentSeverityEnum.default("minor").describe(
    "Only incidents at or above this severity count.",
  ),
});
export type IncidentSeverityParams = z.infer<
  typeof incidentSeverityParamsSchema
>;

/** What the incident outcomes read beyond the entity state. */
export interface IncidentOutcomeDeps {
  /** Open (unresolved) incident ids affecting any of the systems. */
  listOpenIncidentIdsForSystems(
    systemIds: ReadonlyArray<string>,
  ): Promise<string[]>;
  /**
   * The system's newest incident, or with `resolvedOnly` the one resolved
   * last. Undefined when it has none.
   */
  latestIncidentIdForSystem(input: {
    systemId: string;
    resolvedOnly?: boolean;
  }): Promise<string | undefined>;
  /**
   * Since when the incident has been open at its current severity: the last
   * `severity` transition, else its creation time.
   */
  openAtSeveritySince(input: { incidentId: string }): Promise<Date | undefined>;
}

/** Whether `severity` is at least `minSeverity`. */
export function meetsSeverity({
  severity,
  minSeverity,
}: {
  severity: unknown;
  minSeverity: IncidentSeverity;
}): boolean {
  const parsed = IncidentSeverityEnum.safeParse(severity);
  if (!parsed.success) return false;
  return SEVERITY_RANK[parsed.data] >= SEVERITY_RANK[minSeverity];
}

export function anchorIncident({
  state,
}: {
  state: IncidentEntityState;
}): OutcomeAnchor {
  return { systemIds: state.systemIds };
}

/** Whether "Incident is open" holds for this state and params. */
export function isOpenIncident({
  state,
  params,
}: {
  state: IncidentEntityState;
  params: IncidentSeverityParams;
}): boolean {
  return (
    state.status !== "resolved" &&
    meetsSeverity({ severity: state.severity, minSeverity: params.minSeverity })
  );
}

/** Whether a change is the creation of an open incident at the severity. */
export function isIncidentOpened({
  changed,
  params,
}: {
  changed: EntityChangeOf<IncidentEntityState>;
  params: IncidentSeverityParams;
}): boolean {
  if (changed.prev !== null || changed.next === null) return false;
  return (
    changed.next.status !== "resolved" &&
    meetsSeverity({
      severity: changed.next.severity,
      minSeverity: params.minSeverity,
    })
  );
}

const baseSpec = (deps: IncidentOutcomeDeps) => ({
  entity: incidentEntity,
  domain: "incidents",
  noun: "incident",
  targetDimensions: INCIDENT_TARGET_DIMENSIONS,
  anchor: ({ state }: { state: IncidentEntityState }) =>
    anchorIncident({ state }),
  // One window / incident covers several systems.
  subjectCardinality: "many" as const,
  latestInstanceFor: ({ systemId }: { systemId: string }) =>
    deps.latestIncidentIdForSystem({ systemId }),
});

export function createIncidentOpenedOutcome(
  deps: IncidentOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "event",
    id: INCIDENT_OUTCOME_IDS.opened,
    label: "Incident opened",
    description:
      "Fires when a new incident is created for a system, optionally only at or above a severity.",
    keywords: ["declared", "opened", "reported"],
    icon: "Siren",
    params: new Versioned({ version: 1, schema: incidentSeverityParamsSchema }),
    matches: ({ changed, params }) => isIncidentOpened({ changed, params }),
  });
}

export function createIncidentOpenOutcome(
  deps: IncidentOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "state",
    id: INCIDENT_OUTCOME_IDS.open,
    label: "System has an open incident",
    conditionLabel: "System has an open incident",
    conditionOnly: true,
    description:
      "Condition: an unresolved incident affects the system, at or above a severity.",
    keywords: ["ongoing", "active"],
    icon: "CircleExclamationPoint",
    params: new Versioned({ version: 1, schema: incidentSeverityParamsSchema }),
    holds: ({ state, params }) => isOpenIncident({ state, params }),
    instancesFor: ({ systemIds }) =>
      deps.listOpenIncidentIdsForSystems(systemIds),
    heldSince: async ({ entityId, state, params }) =>
      isOpenIncident({ state, params })
        ? deps.openAtSeveritySince({ incidentId: entityId })
        : undefined,
  });
}

export function createIncidentResolvedOutcome(
  deps: IncidentOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "state",
    id: INCIDENT_OUTCOME_IDS.resolved,
    label: "Incident resolved",
    description:
      "Fires when an incident affecting the system is resolved.",
    keywords: ["closed", "fixed", "over"],
    icon: "CircleCheck",
    holds: ({ state }) => state.status === "resolved",
    // The last resolved incident shows the event; an open one shows that it
    // has not happened yet.
    latestInstanceFor: async ({ systemId }) =>
      (await deps.latestIncidentIdForSystem({ systemId, resolvedOnly: true })) ??
      (await deps.latestIncidentIdForSystem({ systemId })),
  });
}

/** Register every incident outcome through the automation outcome point. */
export function registerIncidentOutcomes({
  outcomes,
  deps,
}: {
  outcomes: AutomationOutcomeExtensionPoint;
  deps: IncidentOutcomeDeps;
}): void {
  outcomes.register(createIncidentOpenedOutcome(deps));
  outcomes.register(createIncidentOpenOutcome(deps));
  outcomes.register(createIncidentResolvedOutcome(deps));
}
