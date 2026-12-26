/**
 * Automation outcomes over the `maintenance` entity: "Maintenance starts"
 * with its condition "System is in maintenance", and "Maintenance ends".
 *
 * A maintenance window is anchored to every system it covers
 * (`state.systemIds`). Windows are not per environment, so the outcomes accept
 * no environment dimension.
 *
 * Outcome ids are persisted (stored automations name them): never rename or
 * remove one.
 */
import {
  defineOutcome,
  type AutomationOutcomeExtensionPoint,
  type DefinedOutcome,
  type OutcomeAnchor,
} from "@checkstack/automation-backend-api";
import { type TargetDimension } from "@checkstack/automation-common";
import { maintenanceEntity, type MaintenanceEntityState } from "./entity";

/** Local outcome ids (qualified to `maintenance.<id>` on registration). */
export const MAINTENANCE_OUTCOME_IDS = {
  starts: "maintenance_starts",
  ends: "maintenance_ends",
} as const;

const MAINTENANCE_TARGET_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "teams",
];

/** What the maintenance outcomes read beyond the entity state. */
export interface MaintenanceOutcomeDeps {
  /** In-progress maintenance ids covering any of the systems. */
  listInProgressMaintenanceIdsForSystems(
    systemIds: ReadonlyArray<string>,
  ): Promise<string[]>;
  /**
   * The system's window that started last (with `endedOnly`: that is over),
   * else its next one. Undefined when it has none.
   */
  latestMaintenanceIdForSystem(input: {
    systemId: string;
    endedOnly?: boolean;
  }): Promise<string | undefined>;
  /** When `status` last changed to its current value (null: never). */
  statusSince(input: { maintenanceId: string }): Promise<Date | null>;
}

export function anchorMaintenance({
  state,
}: {
  state: MaintenanceEntityState;
}): OutcomeAnchor {
  return { systemIds: state.systemIds };
}

const baseSpec = (deps: MaintenanceOutcomeDeps) => ({
  entity: maintenanceEntity,
  domain: "maintenance",
  targetDimensions: MAINTENANCE_TARGET_DIMENSIONS,
  anchor: ({ state }: { state: MaintenanceEntityState }) =>
    anchorMaintenance({ state }),
  // One window / incident covers several systems.
  subjectCardinality: "many" as const,
  latestInstanceFor: ({ systemId }: { systemId: string }) =>
    deps.latestMaintenanceIdForSystem({ systemId }),
});

export function createMaintenanceStartsOutcome(
  deps: MaintenanceOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    noun: "maintenance window",
    shape: "state",
    id: MAINTENANCE_OUTCOME_IDS.starts,
    label: "Maintenance starts",
    conditionLabel: "System is in maintenance",
    description:
      "Fires when a planned maintenance window for the system begins. As a condition, checks whether the system is in maintenance right now.",
    keywords: ["in progress", "downtime window", "scheduled work"],
    icon: "Wrench",
    holds: ({ state }) => state.status === "in_progress",
    instancesFor: ({ systemIds }) =>
      deps.listInProgressMaintenanceIdsForSystems(systemIds),
    heldSince: async ({ entityId, state }) => {
      if (state.status !== "in_progress") return;
      const since = await deps.statusSince({ maintenanceId: entityId });
      return since ?? new Date(state.startAt);
    },
  });
}

export function createMaintenanceEndsOutcome(
  deps: MaintenanceOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    noun: "maintenance window",
    shape: "state",
    id: MAINTENANCE_OUTCOME_IDS.ends,
    label: "Maintenance ends",
    description:
      "Fires when a maintenance window for the system is completed.",
    keywords: ["finished", "closed", "back from maintenance"],
    icon: "CalendarCheck",
    holds: ({ state }) => state.status === "completed",
    latestInstanceFor: async ({ systemId }) =>
      (await deps.latestMaintenanceIdForSystem({ systemId, endedOnly: true })) ??
      (await deps.latestMaintenanceIdForSystem({ systemId })),
  });
}

/** Register every maintenance outcome through the automation outcome point. */
export function registerMaintenanceOutcomes({
  outcomes,
  deps,
}: {
  outcomes: AutomationOutcomeExtensionPoint;
  deps: MaintenanceOutcomeDeps;
}): void {
  outcomes.register(createMaintenanceStartsOutcome(deps));
  outcomes.register(createMaintenanceEndsOutcome(deps));
}
