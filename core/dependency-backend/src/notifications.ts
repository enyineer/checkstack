import {
  OUTWARD_STALE_AFTER_SECONDS,
  isStale,
  type AdvisoryLockService,
  type AuthService,
  type EmitHookFn,
} from "@checkstack/backend-api";
import type { InferClient, Logger } from "@checkstack/common";
import { resolveRoute } from "@checkstack/common";
import {
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import type { IncidentApi } from "@checkstack/incident-common";
import type { NotificationApi } from "@checkstack/notification-common";
import {
  dependencyUpstreamCollapseKey,
  dependencyAlertType,
  dependencyHooks,
  DerivedStateSchema,
} from "@checkstack/dependency-common";
import type { Dependency, DerivedState } from "@checkstack/dependency-common";
import { DEPENDENCY_WARNINGS_CHANGED } from "@checkstack/dependency-common";
import type { DependencyService } from "./services/dependency-service";
import type {
  WarningEvaluationService,
  SystemStatus,
} from "./services/warning-evaluation-service";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { SignalService } from "@checkstack/signal-common";
import * as schema from "./schema";
import { dependencyDerivedStates } from "./schema";
import { eq, inArray } from "drizzle-orm";
import {
  impactNotificationHook,
  type ImpactNotification,
} from "./impact-notification-hook";

type Db = SafeDatabase<typeof schema>;

/**
 * Map derived state to notification importance.
 */
function derivedStateToImportance(
  derivedState: DerivedState,
): "info" | "warning" | "critical" {
  switch (derivedState) {
    case "info": {
      return "info";
    }
    case "degraded": {
      return "warning";
    }
    case "down": {
      return "critical";
    }
  }
}

/**
 * Generate notification title for a dependency-driven state change.
 */
export function buildNotificationTitle({
  derivedState,
  isRecovery,
  systemName,
}: {
  derivedState?: DerivedState;
  isRecovery: boolean;
  systemName?: string;
}): string {
  const prefix = systemName ? `${systemName}: ` : "";

  if (isRecovery) {
    return `${prefix}Dependency impact resolved`;
  }

  switch (derivedState) {
    case "info": {
      return `${prefix}A dependency has a problem (for information)`;
    }
    case "degraded": {
      return `${prefix}Works worse because a dependency has a problem`;
    }
    case "down": {
      return `${prefix}Down because a dependency is down`;
    }
    default: {
      return `${prefix}Dependency impact changed`;
    }
  }
}

/**
 * Generate notification body for a dependency-driven state change.
 */
export function buildNotificationBody({
  upstreamNames,
  derivedState,
  isRecovery,
  systemName,
}: {
  upstreamNames: string[];
  derivedState?: DerivedState;
  isRecovery: boolean;
  systemName?: string;
}): string {
  // No names: every affected dependency is hidden from some readers.
  const upstreamList =
    upstreamNames.length > 0 ? ` (${upstreamNames.join(", ")})` : "";
  const systemRef = systemName ? `**${systemName}**` : "this system";
  // For the start of a sentence.
  const systemSubject = systemName ? systemRef : "This system";

  if (isRecovery) {
    return `All dependencies have recovered. ${systemSubject} is no longer affected by dependency failures.`;
  }

  switch (derivedState) {
    case "info": {
      return `A dependency${upstreamList} has a problem. This does not change the status of ${systemRef}.`;
    }
    case "degraded": {
      return `A dependency${upstreamList} has a problem. ${systemSubject} may work worse.`;
    }
    case "down": {
      return `A dependency${upstreamList} is down. ${systemSubject} counts as down too.`;
    }
    default: {
      return `The status of a dependency has changed${upstreamList}.`;
    }
  }
}

/**
 * Serializes the evaluations across all pods. Two upstream systems that fail
 * together would otherwise both read the old state of a shared downstream
 * system and both announce the change, and an evaluation of older health could
 * overwrite a newer one.
 */
const IMPACT_EVALUATION_LOCK = "dependency.impact-evaluation";

type ImpactLock = Pick<AdvisoryLockService, "withXactLock">;

/**
 * Lets the evaluations of one pod queue up in memory instead of on the lock.
 * Everybody who waits for an advisory lock holds a connection of the small
 * lock pool, which health writes need too. This way a mass outage takes one of
 * them per pod. The lock itself still serializes across pods.
 */
export function createImpactEvaluationLock({
  advisoryLock,
}: {
  advisoryLock: ImpactLock;
}): ImpactLock {
  let last: Promise<unknown> = Promise.resolve();
  return {
    withXactLock: (args) => {
      const run = last.then(() => advisoryLock.withXactLock(args));
      last = run.catch(() => {});
      return run;
    },
  };
}

type ImpactClients = {
  maintenanceClient: Pick<
    InferClient<typeof MaintenanceApi>,
    "hasActiveMaintenanceWithSuppression"
  >;
  incidentClient: Pick<
    InferClient<typeof IncidentApi>,
    "hasActiveIncidentWithSuppression"
  >;
};

/** Every system the changed one can reach: its dependents, and theirs along transitive edges. */
function findDownstreamSystemIds({
  changedSystemId,
  dependencies,
}: {
  changedSystemId: string;
  dependencies: Dependency[];
}): string[] {
  const found = new Set<string>();
  const queue = dependencies
    .filter((dep) => dep.targetSystemId === changedSystemId)
    .map((dep) => dep.sourceSystemId);
  while (queue.length > 0) {
    const systemId = queue.pop()!;
    if (found.has(systemId)) continue;
    found.add(systemId);
    for (const dep of dependencies) {
      if (dep.targetSystemId === systemId && dep.transitive) {
        queue.push(dep.sourceSystemId);
      }
    }
  }
  return [...found];
}

/**
 * The systems whose health decides the impact on `systemIds`: those they depend
 * on, and theirs along transitive edges.
 */
function findUpstreamSystemIds({
  systemIds,
  dependencies,
}: {
  systemIds: string[];
  dependencies: Dependency[];
}): Set<string> {
  const upstreams = new Set<string>();
  const visited = new Set<string>();
  const queue = [...systemIds];
  while (queue.length > 0) {
    const systemId = queue.pop()!;
    if (visited.has(systemId)) continue;
    visited.add(systemId);
    for (const dep of dependencies) {
      if (dep.sourceSystemId !== systemId) continue;
      upstreams.add(dep.targetSystemId);
      if (dep.transitive) queue.push(dep.targetSystemId);
    }
  }
  return upstreams;
}

/** Whether a maintenance or an incident on the upstream asks for silence. */
async function isUpstreamSuppressed({
  systemId,
  maintenanceClient,
  incidentClient,
  logger,
}: ImpactClients & { systemId: string; logger: Logger }): Promise<boolean> {
  const checks = {
    maintenance: () =>
      maintenanceClient.hasActiveMaintenanceWithSuppression({ systemId }),
    incident: () => incidentClient.hasActiveIncidentWithSuppression({ systemId }),
  };
  for (const [what, check] of Object.entries(checks)) {
    try {
      const { suppressed } = await check();
      if (suppressed) return true;
    } catch (error) {
      // Not knowing means telling: silence is the worse mistake.
      logger.warn(
        `Failed to check ${what} suppression for upstream ${systemId}:`,
        error,
      );
    }
  }
  return false;
}

/**
 * Bring the stored impact of every system downstream of `changedSystemId` in
 * line with the current health, and record who has to be told.
 *
 * A changed state and its announcements (the notification and the automation
 * hook) are written in ONE transaction through the hook outbox, so a state is
 * never marked as announced without the announcement, and a failed send is
 * delivered again by the queue. Any failure here is thrown for the same
 * reason: the caller's work-queue delivery then runs the evaluation again.
 */
export async function evaluateAndNotifyDownstream({
  changedSystemId,
  db,
  advisoryLock,
  dependencyService,
  warningService,
  fetchSystemStatuses,
  maintenanceClient,
  incidentClient,
  signalService,
  logger,
  emitHook,
  occurredAt,
}: ImpactClients & {
  changedSystemId: string;
  db: Db;
  /** See {@link createImpactEvaluationLock}. */
  advisoryLock: ImpactLock;
  dependencyService: Pick<DependencyService, "getAllDependencies">;
  warningService: WarningEvaluationService;
  /** Throws when health cannot be read: unknown is not "recovered". */
  fetchSystemStatuses: (
    systemIds: string[],
  ) => Promise<Map<string, SystemStatus>>;
  signalService: Pick<SignalService, "broadcast">;
  logger: Logger;
  emitHook: EmitHookFn;
  /**
   * When the upstream changed. A change from long ago (no instance ran) brings
   * the derived states in line, and nobody is told.
   */
  occurredAt: Date;
}): Promise<void> {
  // Most systems have no dependents: they never wait for the lock.
  const knownDeps = await dependencyService.getAllDependencies();
  if (!knownDeps.some((dep) => dep.targetSystemId === changedSystemId)) return;

  const suppressed = await isUpstreamSuppressed({
    systemId: changedSystemId,
    maintenanceClient,
    incidentClient,
    logger,
  });
  const late = isStale({
    since: occurredAt,
    staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
  });

  const changedIds = await advisoryLock.withXactLock({
    key: IMPACT_EVALUATION_LOCK,
    fn: async (): Promise<string[]> => {
      // Edges and health are read under the lock: with older ones, a run that
      // waited would overwrite what a newer run has just stored.
      const allDeps = await dependencyService.getAllDependencies();
      const downstreamIds = findDownstreamSystemIds({
        changedSystemId,
        dependencies: allDeps,
      });
      if (downstreamIds.length === 0) return [];
      const statuses = await fetchSystemStatuses([
        ...new Set([
          ...downstreamIds,
          ...findUpstreamSystemIds({
            systemIds: downstreamIds,
            dependencies: allDeps,
          }),
        ]),
      ]);
      const warnings = warningService.evaluateWarnings({
        systemIds: downstreamIds,
        allDependencies: allDeps,
        systemStatuses: statuses,
      });
      const storedRows = await db
        .select()
        .from(dependencyDerivedStates)
        .where(inArray(dependencyDerivedStates.systemId, downstreamIds));
      const stored = new Map(
        storedRows.map((row) => [
          row.systemId,
          DerivedStateSchema.parse(row.derivedState),
        ]),
      );

      const changes = downstreamIds.flatMap((systemId) => {
        const previousState = stored.get(systemId) ?? null;
        const newState = warnings.get(systemId)?.derivedState ?? null;
        return previousState === newState
          ? []
          : [{ systemId, previousState, newState }];
      });
      if (changes.length === 0) return [];

      await db.transaction(async (tx) => {
        for (const { systemId, newState } of changes) {
          if (newState) {
            const values = { derivedState: newState, updatedAt: new Date() };
            await tx
              .insert(dependencyDerivedStates)
              .values({ systemId, ...values })
              .onConflictDoUpdate({
                target: dependencyDerivedStates.systemId,
                set: values,
              });
          } else {
            await tx
              .delete(dependencyDerivedStates)
              .where(eq(dependencyDerivedStates.systemId, systemId));
          }
          if (suppressed || late) continue;
          await emitHook({
            hook: impactNotificationHook,
            tx,
            occurredAt,
            payload: {
              id: crypto.randomUUID(),
              changedSystemId,
              systemId,
              systemName: statuses.get(systemId)?.systemName ?? null,
              derivedState: newState,
              upstreams:
                warnings.get(systemId)?.affectedUpstreams.map((upstream) => ({
                  systemId: upstream.systemId,
                  systemName: upstream.systemName,
                })) ?? [],
            },
          });
        }
        // Every transition, also a suppressed one: an automation may react to
        // the impact whether or not people are told.
        await emitHook({
          hook: dependencyHooks.impactPropagated,
          tx,
          occurredAt,
          payload: {
            sourceSystemId: changedSystemId,
            affectedSystems: changes,
            timestamp: occurredAt.toISOString(),
          },
        });
      });
      return changes.map((change) => change.systemId);
    },
  });

  if (changedIds.length > 0) {
    await signalService.broadcast({
      signal: DEPENDENCY_WARNINGS_CHANGED,
      payload: { affectedSystemIds: changedIds },
    });
  }
}

const DERIVED_STATE_RANK: Record<DerivedState, number> = {
  info: 0,
  degraded: 1,
  down: 2,
};

/**
 * After the edges changed: take back stored impact that no edge and no health
 * carries anymore, so the next time it happens it is announced again. It only
 * ever lowers a stored state (a worse one is found and announced by the next
 * upstream change), and tells nobody: somebody edited the graph.
 */
export async function reconcileDerivedStates({
  db,
  advisoryLock,
  dependencyService,
  warningService,
  fetchSystemStatuses,
  signalService,
}: {
  db: Db;
  advisoryLock: ImpactLock;
  dependencyService: Pick<DependencyService, "getAllDependencies">;
  warningService: WarningEvaluationService;
  fetchSystemStatuses: (
    systemIds: string[],
  ) => Promise<Map<string, SystemStatus>>;
  signalService: Pick<SignalService, "broadcast">;
}): Promise<void> {
  const changedIds = await advisoryLock.withXactLock({
    key: IMPACT_EVALUATION_LOCK,
    fn: async (): Promise<string[]> => {
      const rows = await db.select().from(dependencyDerivedStates);
      if (rows.length === 0) return [];
      const systemIds = rows.map((row) => row.systemId);
      const allDeps = await dependencyService.getAllDependencies();
      const statuses = await fetchSystemStatuses([
        ...new Set([
          ...systemIds,
          ...findUpstreamSystemIds({ systemIds, dependencies: allDeps }),
        ]),
      ]);
      const warnings = warningService.evaluateWarnings({
        systemIds,
        allDependencies: allDeps,
        systemStatuses: statuses,
      });

      const lowered = rows.flatMap((row) => {
        const state = warnings.get(row.systemId)?.derivedState;
        const stored = DerivedStateSchema.parse(row.derivedState);
        return !state || DERIVED_STATE_RANK[state] < DERIVED_STATE_RANK[stored]
          ? [{ systemId: row.systemId, state }]
          : [];
      });
      for (const { systemId, state } of lowered) {
        const where = eq(dependencyDerivedStates.systemId, systemId);
        await (state
          ? db
              .update(dependencyDerivedStates)
              .set({ derivedState: state, updatedAt: new Date() })
              .where(where)
          : db.delete(dependencyDerivedStates).where(where));
      }
      return lowered.map((change) => change.systemId);
    },
  });

  if (changedIds.length > 0) {
    await signalService.broadcast({
      signal: DEPENDENCY_WARNINGS_CHANGED,
      payload: { affectedSystemIds: changedIds },
    });
  }
}

const systemUrl = (systemId: string): string =>
  resolveRoute(catalogRoutes.routes.systemDetail, { systemId });

/**
 * Tell the followers of one downstream system about a changed impact.
 *
 * The recipients follow the DOWNSTREAM system, which says nothing about the
 * dependency behind the problem: a dependency that is private to a team is
 * never named, and the link then leads to the downstream system, whose page
 * shows each reader the dependencies they may see.
 *
 * All messages of one upstream event share a collapse key, so somebody who
 * follows several downstream systems sees one card. The recorded id is the
 * idempotency key: a message that is delivered again reaches nobody twice.
 */
export async function sendImpactNotification({
  notification,
  auth,
  notificationClient,
}: {
  notification: ImpactNotification;
  auth: Pick<AuthService, "filterPublicObjectIds">;
  notificationClient: Pick<
    InferClient<typeof NotificationApi>,
    "notifyFollowers"
  >;
}): Promise<void> {
  const { changedSystemId, systemId, derivedState, upstreams } = notification;
  const systemName = notification.systemName ?? undefined;
  const publicIds = new Set(
    await auth.filterPublicObjectIds({
      objectType: catalogResourceTypes.system,
      objectIds: [
        ...new Set([changedSystemId, ...upstreams.map((u) => u.systemId)]),
      ],
    }),
  );
  const isRecovery = derivedState === null;

  await notificationClient.notifyFollowers({
    alertTypeId: dependencyAlertType.id,
    // Over only when NOTHING upstream affects the system anymore: a message
    // about an impact that got smaller is still about a problem.
    stage: isRecovery ? "over" : "update",
    about: [dependencyAlertType.about(catalogSystemTarget, systemId)],
    title: buildNotificationTitle({
      derivedState: derivedState ?? undefined,
      isRecovery,
      systemName,
    }),
    body: buildNotificationBody({
      upstreamNames: upstreams
        .filter((upstream) => publicIds.has(upstream.systemId))
        .map((upstream) => upstream.systemName),
      derivedState: derivedState ?? undefined,
      isRecovery,
      systemName,
    }),
    importance: derivedState ? derivedStateToImportance(derivedState) : "info",
    action: publicIds.has(changedSystemId)
      ? { label: "View root cause", url: systemUrl(changedSystemId) }
      : { label: "View system", url: systemUrl(systemId) },
    collapseKey: dependencyUpstreamCollapseKey(changedSystemId),
    subjects: [
      createSystemSubject({
        id: systemId,
        name: systemName ?? "Unknown system",
        url: systemUrl(systemId),
      }),
    ],
    idempotencyKey: `dependency-impact:${notification.id}`,
  });
}
