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
import { statusVisibleCheckIds } from "../system-read-filter";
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
 * `healthcheck.getSystemHealthOverview` (parent on `catalog.system`), and like
 * there every entry that names a check is narrowed to the checks the caller may
 * see (`statusVisibleCheckIds`). The status of the system counts all of them.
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
    readSituation: async ({ systemId, environmentId, user, auth }) => {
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

      const visibleIds = await statusVisibleCheckIds({
        user,
        auth,
        ids: checks.map((check) => check.configurationId),
      });
      const failingIds = checks
        .filter(
          (check) =>
            check.enabled &&
            !check.paused &&
            check.status !== "healthy" &&
            visibleIds.has(check.configurationId),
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
          visibleIds,
          transitions: latestTransitions,
          failingRuns: explained.map(({ configurationId, timestamp, result, explanation }) => ({
            configurationId,
            timestamp,
            reason: summarizeRunFailure({ result, explanation }),
          })),
        }),
      };
    },
    readActivity: async ({ systemId, before, limit, user, auth }) => {
      const transitions = schema.healthCheckStateTransitions;
      const configurations = schema.healthCheckConfigurations;
      const changeLog = schema.healthCheckConfigChanges;
      const [assigned, withTransitions, withChanges] = await Promise.all([
        db
          .select({ id: schema.systemHealthChecks.configurationId })
          .from(schema.systemHealthChecks)
          .where(eq(schema.systemHealthChecks.systemId, systemId)),
        db
          .selectDistinct({ id: transitions.configurationId })
          .from(transitions)
          .where(eq(transitions.systemId, systemId)),
        db
          .selectDistinct({ id: changeLog.configurationId })
          .from(changeLog)
          .where(eq(changeLog.systemId, systemId)),
      ]);
      // Narrow the checks first: filtering the rows after the limit would
      // return a short page although older visible entries exist.
      const visibleIds = await statusVisibleCheckIds({
        user,
        auth,
        ids: new Set(
          [...assigned, ...withTransitions, ...withChanges].map((row) => row.id),
        ),
      });
      if (visibleIds.size === 0) return { accessible: true, value: [] };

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
              inArray(transitions.configurationId, [...visibleIds]),
              lt(transitions.transitionedAt, before),
            ),
          )
          .orderBy(desc(transitions.transitionedAt), desc(transitions.id))
          .limit(limit),
        listConfigChangesForSystem({
          db,
          systemId,
          assignedIds: assigned
            .map((row) => row.id)
            .filter((id) => visibleIds.has(id)),
          visibleIds: [...visibleIds],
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
          showDeletedNames: user?.type === "service",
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
