import { and, desc, eq, inArray, lt, ne } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  defineSystemHubChangeHook,
  type SystemHubContributor,
} from "@checkstack/catalog-backend-api";
import { healthCheckAccess, type RunExplanation } from "@checkstack/healthcheck-common";
import { summarizeRunFailure } from "../run-failure-summary";
import * as schema from "../schema";
import { listConfigChangesForSystem } from "../config-change-log";
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
import {
  buildHealthcheckActivity,
  buildHealthcheckSituation,
  type OverviewCheck,
} from "./situation.logic";
import { HEALTHCHECK_HUB_SOURCE_ID } from "./source-id";

/**
 * The health-check plugin's system hub contributor: status + since, per
 * environment status, failing checks (with locations and the newest failing
 * result) and recent activity (status transitions + the configuration change
 * log).
 *
 * Access follows the system's own readability, like
 * `healthcheck.getSystemHealthOverview` (parent on `catalog.system`).
 * Everything reads the shared Postgres tables: the overview is the same
 * single-transaction read the system page uses; the extra reads are indexed
 * per-system queries (`health_check_state_transitions_system_recent_idx`,
 * `health_check_runs_check_recent_idx`, the change-log indexes).
 */
export function createHealthcheckHubContributor({
  db,
  getSystemHealthOverview,
  explainRuns,
}: {
  db: SafeDatabase<typeof schema>;
  getSystemHealthOverview: (
    systemId: string,
  ) => Promise<{ checks: OverviewCheck[] }>;
  /** Why each run failed, by its check's current settings (`withRunExplanations`). */
  explainRuns: <TRun extends { configurationId: string; result: Record<string, unknown> }>(
    runs: ReadonlyArray<TRun>,
  ) => Promise<Array<TRun & { explanation: RunExplanation }>>;
}): SystemHubContributor {
  return {
    id: HEALTHCHECK_HUB_SOURCE_ID,
    access: { kind: "system", rule: healthCheckAccess.status },
    readSituation: async ({ systemId, environmentId }) => {
      const transitions = schema.healthCheckStateTransitions;
      const runs = schema.healthCheckRuns;
      const [{ checks }, latestTransitions] = await Promise.all([
        getSystemHealthOverview(systemId),
        db
          .selectDistinctOn([transitions.environmentId], {
            environmentId: transitions.environmentId,
            toStatus: transitions.toStatus,
            at: transitions.transitionedAt,
          })
          .from(transitions)
          .where(eq(transitions.systemId, systemId))
          .orderBy(transitions.environmentId, desc(transitions.transitionedAt)),
      ]);

      const failingIds = checks
        .filter(
          (check) =>
            check.enabled && !check.paused && check.status !== "healthy",
        )
        .map((check) => check.configurationId);
      const failingRuns =
        failingIds.length === 0
          ? []
          : await db
              .selectDistinctOn([runs.configurationId], {
                configurationId: runs.configurationId,
                result: runs.result,
                timestamp: runs.timestamp,
              })
              .from(runs)
              .where(
                and(
                  eq(runs.systemId, systemId),
                  inArray(runs.configurationId, failingIds),
                  ne(runs.status, "healthy"),
                ),
              )
              .orderBy(runs.configurationId, desc(runs.timestamp));

      const explained = await explainRuns(
        failingRuns.map((run) => ({ ...run, result: run.result ?? {} })),
      );

      return {
        accessible: true,
        value: buildHealthcheckSituation({
          systemId,
          environmentId,
          checks,
          transitions: latestTransitions,
          failingRuns: explained.map(({ configurationId, timestamp, result, explanation }) => ({
            configurationId,
            timestamp,
            reason: summarizeRunFailure({ result, explanation }),
          })),
        }),
      };
    },
    readActivity: async ({ systemId, before, limit }) => {
      const transitions = schema.healthCheckStateTransitions;
      const configurations = schema.healthCheckConfigurations;
      const assignments = await db
        .select({ configurationId: schema.systemHealthChecks.configurationId })
        .from(schema.systemHealthChecks)
        .where(eq(schema.systemHealthChecks.systemId, systemId));
      const assignedIds = assignments.map((row) => row.configurationId);

      const [transitionRows, changes] = await Promise.all([
        db
          .select({
            id: transitions.id,
            configurationId: transitions.configurationId,
            configurationName: configurations.name,
            environmentId: transitions.environmentId,
            fromStatus: transitions.fromStatus,
            toStatus: transitions.toStatus,
            transitionedAt: transitions.transitionedAt,
          })
          .from(transitions)
          .innerJoin(
            configurations,
            eq(configurations.id, transitions.configurationId),
          )
          .where(
            and(
              eq(transitions.systemId, systemId),
              lt(transitions.transitionedAt, before),
            ),
          )
          .orderBy(desc(transitions.transitionedAt))
          .limit(limit),
        listConfigChangesForSystem({
          db,
          systemId,
          configurationIds: assignedIds,
          before,
          limit,
        }),
      ]);

      // Unassigned/deleted configurations: link only to ones that still exist.
      const changedIds = [
        ...new Set(changes.map((change) => change.configurationId)),
      ];
      const existing =
        changedIds.length === 0
          ? []
          : await db
              .select({ id: configurations.id })
              .from(configurations)
              .where(inArray(configurations.id, changedIds));
      const existingIds = new Set(existing.map((row) => row.id));

      return {
        accessible: true,
        value: buildHealthcheckActivity({
          systemId,
          transitions: transitionRows,
          changes,
          deletedConfigurationIds: new Set(
            changedIds.filter((id) => !existingIds.has(id)),
          ),
          limit,
        }),
      };
    },
    changeHooks: [
      defineSystemHubChangeHook({
        hook: healthCheckHooks.assignmentChanged,
        systemIds: (payload) => [payload.systemId],
      }),
    ],
  };
}
