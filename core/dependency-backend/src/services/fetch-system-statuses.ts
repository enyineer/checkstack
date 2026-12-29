import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import {
  MAX_BULK_SYSTEM_IDS,
  type HealthCheckApi,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import type { SystemStatus, SliceStatus } from "./warning-evaluation-service";

type HealthCheckStatus = "healthy" | "degraded" | "unhealthy";

/** Map a health-check status enum to the dependency status vocabulary. */
function toDependencyStatus(
  status: HealthCheckStatus,
): "operational" | "degraded" | "down" {
  if (status === "unhealthy") return "down";
  if (status === "degraded") return "degraded";
  return "operational";
}

function toSlice(source: {
  status: SystemHealthStatus;
  checkStatuses: Array<{ configurationId: string; status: SystemHealthStatus }>;
}): SliceStatus {
  return {
    // An UNMEASURED upstream must not raise a dependency warning: "we have not
    // measured this" is not evidence that a downstream is at risk, and treating
    // it as `down` would alarm on every newly-added system. It maps to
    // `operational` here purely so dependency alerting behaves exactly as it did
    // before `unknown` existed - deliberately NOT a claim that the system is
    // healthy, which is what the catalog and status page now report honestly.
    status:
      source.status === "unknown"
        ? "operational"
        : toDependencyStatus(source.status),
    // A check that has never run says nothing about the dependency, so it is
    // dropped rather than counted as passing.
    healthCheckStatuses: source.checkStatuses
      .filter(
        (cs): cs is typeof cs & { status: HealthCheckStatus } =>
          cs.status !== "unknown",
      )
      .map((cs) => ({
        healthCheckId: cs.configurationId,
        status: cs.status,
      })),
  };
}

/**
 * Build the `SystemStatus` map the warning evaluator consumes.
 *
 * Uses the per-(system, check, environment) health matrix so environment- and
 * check-scoped dependency cells can read the exact slice they target. Catalog
 * names are joined in.
 *
 * A failed read throws: "health could not be read" is not "healthy", and a
 * caller that took it for healthy would announce a recovery that never
 * happened. Shared by the RPC router, the notifier and the triage source so
 * all of them see identical per-environment data.
 */
export async function buildSystemStatuses({
  systemIds,
  catalogClient,
  healthCheckClient,
}: {
  systemIds: string[];
  catalogClient: Pick<InferClient<typeof CatalogApi>, "listSystems">;
  healthCheckClient: Pick<
    InferClient<typeof HealthCheckApi>,
    "getBulkSystemHealthMatrix"
  >;
}): Promise<Map<string, SystemStatus>> {
  const statuses = new Map<string, SystemStatus>();
  const { systems } = await catalogClient.listSystems();
  const names = new Map(systems.map((system) => [system.id, system.name]));
  const known = systemIds.filter((systemId) => names.has(systemId));

  // The read accepts a limited number of ids per call.
  for (let start = 0; start < known.length; start += MAX_BULK_SYSTEM_IDS) {
    const chunk = known.slice(start, start + MAX_BULK_SYSTEM_IDS);
    const { statuses: matrix } =
      await healthCheckClient.getBulkSystemHealthMatrix({ systemIds: chunk });
    for (const systemId of chunk) {
      const systemName = names.get(systemId) ?? "Unknown system";
      const health = matrix[systemId];
      if (!health) {
        statuses.set(systemId, { systemId, systemName, status: "operational" });
        continue;
      }
      statuses.set(systemId, {
        systemId,
        systemName,
        ...toSlice(health),
        environments: Object.fromEntries(
          Object.entries(health.environments).map(([id, slice]) => [
            id,
            toSlice(slice),
          ]),
        ),
      });
    }
  }
  return statuses;
}
