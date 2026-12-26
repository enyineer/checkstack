/**
 * Automation outcomes over the `health` entity: "System goes down",
 * "System becomes degraded", "System recovers" and their conditions ("System
 * is unhealthy / degraded / healthy").
 *
 * The `health` entity id is the bare `<systemId>` for the system rollup or
 * `<systemId>::<environmentId>` for one environment's slice, so `anchor` reads
 * both from the id. `instancesFor` returns rollup ids for an unscoped target
 * and per-environment slice ids when the target names (or excludes)
 * environments; a system with no enabled, running check has no `health`
 * entity and yields nothing (the same existence gate as the entity's `read`).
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
import { healthEntity, type HealthEntityState } from "./health-entity";
import {
  encodeHealthEntityId,
  parseHealthEntityId,
} from "@checkstack/healthcheck-backend-api";

/** Local outcome ids (qualified to `healthcheck.<id>` on registration). */
export const HEALTH_OUTCOME_IDS = {
  becomesUnhealthy: "system_becomes_unhealthy",
  becomesDegraded: "system_becomes_degraded",
  recovers: "system_recovers",
} as const;

const HEALTH_TARGET_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "environments",
  "teams",
];

/** How many systems' environments are resolved in parallel. */
const ENVIRONMENT_LOOKUP_CONCURRENCY = 20;

/** Params of "System goes down". */
export const systemBecomesUnhealthyParamsSchema = z.object({
  includeDegraded: z
    .boolean()
    .default(false)
    .describe("Also count a degraded system as down."),
});
export type SystemBecomesUnhealthyParams = z.infer<
  typeof systemBecomesUnhealthyParamsSchema
>;

/** What the health outcomes read beyond the entity state. */
export interface HealthOutcomeDeps {
  /**
   * Per system: the environment selector of each ENABLED assignment of a
   * running check (`null` = every environment). Systems absent have no
   * `health` entity.
   */
  listEnabledAssignmentEnvironments(
    systemIds: ReadonlyArray<string>,
  ): Promise<Map<string, Array<string[] | null>>>;
  /** The environment ids a system currently belongs to (catalog). */
  resolveSystemEnvironmentIds(input: { systemId: string }): Promise<string[]>;
  /**
   * When `status` of this `health` entity last changed to its current value
   * (`entity_transitions`), or null when it never changed.
   */
  statusSince(input: { entityId: string }): Promise<Date | null>;
}

/** Anchor a `health` entity id (`<systemId>` or `<systemId>::<envId>`). */
export function anchorHealthEntity({
  entityId,
}: {
  entityId: string;
}): OutcomeAnchor {
  const { systemId, environmentId } = parseHealthEntityId(entityId);
  return environmentId === null
    ? { systemIds: [systemId] }
    : { systemIds: [systemId], environmentId };
}

/** Whether "System is down" holds for this state and params. */
export function isUnhealthy({
  state,
  params,
}: {
  state: HealthEntityState;
  params: SystemBecomesUnhealthyParams;
}): boolean {
  return (
    state.status === "unhealthy" ||
    (params.includeDegraded && state.status === "degraded")
  );
}

/**
 * The effective environments of one system's assignments: the union over its
 * assignments of `null` (all memberships), `[]` (env-less) or an explicit
 * subset intersected with membership. Mirrors `resolveEffectiveEnvironments`.
 */
function effectiveEnvironmentIds({
  selectors,
  membership,
}: {
  selectors: ReadonlyArray<string[] | null>;
  membership: ReadonlyArray<string>;
}): string[] {
  const out = new Set<string>();
  for (const selector of selectors) {
    if (selector === null) {
      for (const id of membership) out.add(id);
      continue;
    }
    const wanted = new Set(selector);
    for (const id of membership) if (wanted.has(id)) out.add(id);
  }
  return [...out];
}

async function mapWithConcurrency<T, R>({
  items,
  limit,
  fn,
}: {
  items: ReadonlyArray<T>;
  limit: number;
  fn: (item: T) => Promise<R>;
}): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    const chunk = items.slice(i, i + limit);
    results.push(...(await Promise.all(chunk.map((item) => fn(item)))));
  }
  return results;
}

/**
 * The `health` entity ids inside a resolved target.
 *
 * - No environment scope: one rollup id (`<systemId>`) per system that has a
 *   `health` entity.
 * - `environmentIds`: the `<systemId>::<envId>` slices of those environments
 *   the system's enabled checks actually run in.
 * - `excludeEnvironmentIds` alone: every slice except the excluded ones; a
 *   system whose checks run env-less keeps its bare id (it has no slice to
 *   exclude).
 */
export async function healthInstancesFor({
  deps,
  systemIds,
  environmentIds,
  excludeEnvironmentIds,
}: {
  deps: HealthOutcomeDeps;
  systemIds: ReadonlyArray<string>;
  environmentIds?: ReadonlyArray<string>;
  excludeEnvironmentIds?: ReadonlyArray<string>;
}): Promise<string[]> {
  if (systemIds.length === 0) return [];
  const assignments = await deps.listEnabledAssignmentEnvironments(systemIds);
  const present = systemIds.filter((id) => assignments.has(id));
  const scoped =
    (environmentIds !== undefined && environmentIds.length > 0) ||
    (excludeEnvironmentIds !== undefined && excludeEnvironmentIds.length > 0);
  if (!scoped) return present;

  const include =
    environmentIds && environmentIds.length > 0
      ? new Set(environmentIds)
      : undefined;
  const exclude = new Set(excludeEnvironmentIds);

  const perSystem = await mapWithConcurrency({
    items: present,
    limit: ENVIRONMENT_LOOKUP_CONCURRENCY,
    fn: async (systemId) => {
      const membership = await deps.resolveSystemEnvironmentIds({ systemId });
      const effective = effectiveEnvironmentIds({
        selectors: assignments.get(systemId) ?? [],
        membership,
      });
      if (effective.length === 0) {
        // Checks run env-less: only an exclude-only scope keeps the system.
        return include === undefined ? [systemId] : [];
      }
      return effective
        .filter((envId) => (include ? include.has(envId) : true))
        .filter((envId) => !exclude.has(envId))
        .map((envId) => encodeHealthEntityId({ systemId, environmentId: envId }));
    },
  });
  return perSystem.flat();
}

function baseSpec(deps: HealthOutcomeDeps) {
  return {
    domain: "health",
    entity: healthEntity,
    targetDimensions: HEALTH_TARGET_DIMENSIONS,
    anchor: ({ entityId }: { entityId: string }) =>
      anchorHealthEntity({ entityId }),
    instancesFor: (input: {
      systemIds: ReadonlyArray<string>;
      environmentIds?: ReadonlyArray<string>;
      excludeEnvironmentIds?: ReadonlyArray<string>;
    }) => healthInstancesFor({ deps, ...input }),
    latestInstanceFor: async ({
      systemId,
      environmentId,
    }: {
      systemId: string;
      environmentId?: string;
    }) => {
      const [id] = await healthInstancesFor({
        deps,
        systemIds: [systemId],
        environmentIds: environmentId === undefined ? undefined : [environmentId],
      });
      return id;
    },
  };
}

/**
 * Since when the outcome has held: when `status` last changed to its current
 * value. With `includeDegraded`, a `degraded -> unhealthy` step restarts the
 * clock, so a `for:` never claims longer than the current status has lasted.
 */
async function heldSinceStatus({
  deps,
  entityId,
  holds,
}: {
  deps: HealthOutcomeDeps;
  entityId: string;
  holds: boolean;
}): Promise<Date | undefined> {
  if (!holds) return undefined;
  return (await deps.statusSince({ entityId })) ?? undefined;
}

export function createSystemBecomesUnhealthyOutcome(
  deps: HealthOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "state",
    id: HEALTH_OUTCOME_IDS.becomesUnhealthy,
    label: "System goes down",
    conditionLabel: "System is down",
    description:
      "Fires when a system's health checks report it down. It can also fire when the system becomes degraded.",
    keywords: ["unhealthy", "failing", "outage"],
    icon: "HeartCrack",
    params: new Versioned({
      version: 1,
      schema: systemBecomesUnhealthyParamsSchema,
    }),
    holds: ({ state, params }) => isUnhealthy({ state, params }),
    heldSince: ({ entityId, state, params }) =>
      heldSinceStatus({
        deps,
        entityId,
        holds: isUnhealthy({ state, params }),
      }),
  });
}

export function createSystemBecomesDegradedOutcome(
  deps: HealthOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "state",
    id: HEALTH_OUTCOME_IDS.becomesDegraded,
    label: "System becomes degraded",
    conditionLabel: "System is degraded",
    description:
      "Fires when a system's health checks report it degraded but not fully down.",
    keywords: ["partially failing", "slow", "flaky"],
    icon: "TriangleExclamationPoint",
    holds: ({ state }) => state.status === "degraded",
    heldSince: ({ entityId, state }) =>
      heldSinceStatus({ deps, entityId, holds: state.status === "degraded" }),
  });
}

export function createSystemRecoversOutcome(
  deps: HealthOutcomeDeps,
): DefinedOutcome {
  return defineOutcome({
    ...baseSpec(deps),
    shape: "state",
    id: HEALTH_OUTCOME_IDS.recovers,
    label: "System recovers",
    conditionLabel: "System is up",
    description:
      "Fires when a system that was down or degraded is up again.",
    keywords: ["healthy", "recovered", "back up", "all checks passing"],
    icon: "HeartPulse",
    holds: ({ state }) => state.status === "healthy",
    heldSince: ({ entityId, state }) =>
      heldSinceStatus({ deps, entityId, holds: state.status === "healthy" }),
  });
}

/** Register every health outcome through the automation outcome point. */
export function registerHealthOutcomes({
  outcomes,
  deps,
}: {
  outcomes: AutomationOutcomeExtensionPoint;
  deps: HealthOutcomeDeps;
}): void {
  outcomes.register(createSystemBecomesUnhealthyOutcome(deps));
  outcomes.register(createSystemBecomesDegradedOutcome(deps));
  outcomes.register(createSystemRecoversOutcome(deps));
}
