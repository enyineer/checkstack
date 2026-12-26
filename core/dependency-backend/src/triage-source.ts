import type { InferClient, Logger } from "@checkstack/common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
  type TriageSeverity,
} from "@checkstack/triage-common";
import {
  signalToDraft,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import {
  dependencyAccess,
  deriveDependencySignals,
  type DependencyWarning,
  pluginMetadata,
} from "@checkstack/dependency-common";
import type { DependencyService } from "./services/dependency-service";
import type {
  SystemStatus,
  WarningEvaluationService,
} from "./services/warning-evaluation-service";

/**
 * The triage issue kind this plugin reports.
 */
/** The qualified id of this plugin's triage issue source. */
export const DEPENDENCY_TRIAGE_SOURCE_ID = "dependency.issues";

export const DEPENDENCY_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "dependency",
  label: "Dependency",
  reason: "Dependency problem",
  // It follows from the checks of a system this one needs, so visitors see it.
  countsForVisitors: true,
});

const STATE_SEVERITY: Record<DependencyWarning["derivedState"], TriageSeverity> =
  {
    down: "error",
    degraded: "warn",
    info: "info",
  };

/**
 * Pure deriver: one triage issue per (downstream system, affected upstream),
 * keyed by the upstream system id and carrying it as `causedBySystemId`, so
 * triage can fold the downstream system under its upstream on Home
 * (aggregation rule 3). The label / status / link come from the dashboard's
 * {@link deriveDependencySignals}; the title names the upstream.
 */
export function deriveDependencyTriageDrafts({
  warnings,
}: {
  warnings: Record<string, DependencyWarning>;
}): TriageIssueDraft[] {
  const signals = deriveDependencySignals({ warnings });
  const drafts: TriageIssueDraft[] = [];
  for (const [systemId, warning] of Object.entries(warnings)) {
    const signal = signals[systemId]?.[0];
    if (!warning || !signal) continue;
    const severity = STATE_SEVERITY[warning.derivedState];
    for (const upstream of warning.affectedUpstreams) {
      drafts.push(
        signalToDraft({
          systemId,
          dedupeKey: upstream.systemId,
          kind: DEPENDENCY_TRIAGE_KIND.id,
          severity,
          signal: {
            ...signal,
            label: `${upstream.systemName} is ${upstream.ownStatus}`,
            detail: upstream.dependencyLabel ?? signal.label,
          },
          extra: { causedBySystemId: upstream.systemId },
        }),
      );
    }
  }
  return drafts;
}

/**
 * Build the dependency plugin's triage source.
 *
 * It evaluates dependency warnings for ALL systems globally from the shared,
 * durable `dependencies` table (so the answer is identical on every pod) and
 * derives one issue per affected upstream. Triage gates the result on
 * `dependency.read` (global rule or a team grant on the system).
 */
export function createDependencyTriageSource({
  service,
  warningService,
  catalogClient,
  healthCheckClient,
  logger,
  notifier,
}: {
  service: DependencyService;
  warningService: WarningEvaluationService;
  catalogClient: InferClient<typeof CatalogApi>;
  healthCheckClient: InferClient<typeof HealthCheckApi>;
  logger: Logger;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  /**
   * Build system statuses for warning evaluation across the given systems.
   * Mirrors the router/afterPluginsReady `fetchSystemStatuses` helpers: it
   * combines catalog system names with bulk health status, defaulting to
   * operational when health data is unavailable.
   */
  async function fetchSystemStatuses(
    systemIds: string[],
  ): Promise<Map<string, SystemStatus>> {
    const statuses = new Map<string, SystemStatus>();
    const { systems } = await catalogClient.listSystems();
    const systemMap = new Map(systems.map((s) => [s.id, s]));

    try {
      const { statuses: healthStatuses } =
        await healthCheckClient.getBulkSystemHealthStatus({ systemIds });

      for (const systemId of systemIds) {
        const system = systemMap.get(systemId);
        if (!system) continue;

        const healthStatus = healthStatuses[systemId];
        if (healthStatus) {
          let overallStatus: "operational" | "degraded" | "down" =
            "operational";
          if (healthStatus.status === "unhealthy") {
            overallStatus = "down";
          } else if (healthStatus.status === "degraded") {
            overallStatus = "degraded";
          }

          statuses.set(systemId, {
            systemId,
            systemName: system.name,
            status: overallStatus,
            // A check that has never run says nothing about the dependency, so
            // it is dropped rather than counted as passing.
            healthCheckStatuses: healthStatus.checkStatuses
              .filter(
                (cs): cs is typeof cs & { status: HealthCheckStatus } =>
                  cs.status !== "unknown",
              )
              .map((cs) => ({
                healthCheckId: cs.configurationId,
                status: cs.status,
              })),
          });
        } else {
          statuses.set(systemId, {
            systemId,
            systemName: system.name,
            status: "operational",
          });
        }
      }
    } catch (error) {
      logger.debug(
        `Failed to bulk-fetch health statuses for triage issues: ${String(error)}`,
      );
      for (const systemId of systemIds) {
        const system = systemMap.get(systemId);
        if (!system) continue;
        statuses.set(systemId, {
          systemId,
          systemName: system.name,
          status: "operational",
        });
      }
    }

    return statuses;
  }

  /**
   * Evaluate dependency warnings for EVERY system that participates in a
   * dependency edge. There is no per-system input here: the contributor reports
   * problems globally, and only systems with an actual warning end up in the
   * result (healthy/empty systems are dropped by the evaluation engine).
   */
  async function evaluateGlobalWarnings(): Promise<
    Record<string, DependencyWarning>
  > {
    const allDeps = await service.getAllDependencies();
    if (allDeps.length === 0) return {};

    // Every system referenced by any edge is both an evaluation target and a
    // status source - source systems can carry a warning, target systems
    // supply the upstream status that drives it.
    const allSystemIds = new Set<string>();
    for (const dep of allDeps) {
      allSystemIds.add(dep.sourceSystemId);
      allSystemIds.add(dep.targetSystemId);
    }
    const systemIds = [...allSystemIds];

    const statuses = await fetchSystemStatuses(systemIds);
    const warningMap = warningService.evaluateWarnings({
      systemIds,
      allDependencies: allDeps,
      systemStatuses: statuses,
    });

    const warnings: Record<string, DependencyWarning> = {};
    for (const [systemId, warning] of warningMap) {
      warnings[systemId] = warning;
    }
    return warnings;
  }

  return {
    id: DEPENDENCY_TRIAGE_SOURCE_ID,
    label: "Dependency problems",
    kinds: [DEPENDENCY_TRIAGE_KIND],
    accessRule: dependencyAccess.dependency.read,
    readAll: async () =>
      deriveDependencyTriageDrafts({ warnings: await evaluateGlobalWarnings() }),
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
