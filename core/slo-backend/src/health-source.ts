import type { InferClient } from "@checkstack/common";
import type { DependencyApi } from "@checkstack/dependency-common";
import type { HealthCheckApi } from "@checkstack/healthcheck-common";
import type { SloEngine, SloRecoveryTimeResolver } from "./slo-engine";

type HealthCheckClient = Pick<
  InferClient<typeof HealthCheckApi>,
  "getSystemHealthStatus" | "getHealthState" | "getHistory"
>;

/**
 * When an objective stopped being down.
 *
 * A system recovers when its overall status does, not when any one of its
 * checks reports a good result: with several checks a passing one keeps
 * reporting all through the outage. The recorded status change is therefore
 * asked first. A single check has no recorded status changes, so there (and
 * where a change was not recorded) the outage ends with the first good result
 * after the last bad one.
 */
export function createRecoveryTimeResolver({
  healthCheckClient,
}: {
  healthCheckClient: HealthCheckClient;
}): SloRecoveryTimeResolver {
  return async ({ systemId, configurationId, state, since }) => {
    if (state === "up" && !configurationId) {
      const { inStatusSince } = await healthCheckClient.getHealthState({ systemId });
      if (inStatusSince && inStatusSince > since) return inStatusSince;
    }

    const scope = { systemId, ...(configurationId ? { configurationId } : {}) };
    const findRun = async (
      query: Pick<
        Parameters<HealthCheckClient["getHistory"]>[0],
        "startDate" | "statusFilter" | "sortOrder"
      >,
    ) => {
      const { runs } = await healthCheckClient.getHistory({ ...scope, ...query, limit: 1 });
      return runs[0] ? new Date(runs[0].timestamp) : null;
    };
    const lastBad = await findRun({
      startDate: since,
      statusFilter: ["degraded", "unhealthy"],
      sortOrder: "desc",
    });
    // Nothing reports any more, so nothing said "healthy" either: the last bad
    // result is the last thing known about the outage.
    if (state === "unmeasured") return lastBad;
    // Without a bad result a good one of ANOTHER check proves nothing.
    if (!lastBad && !configurationId) return null;
    return findRun({
      startDate: lastBad ?? since,
      statusFilter: ["healthy"],
      sortOrder: "asc",
    });
  };
}

/**
 * Give an engine its live reads. None of them catches an error: the engine
 * stops a write when a read fails, and its caller tries again later.
 */
export function wireSloHealthSource({
  engine,
  healthCheckClient,
  dependencyClient,
}: {
  engine: Pick<
    SloEngine,
    "setHealthReader" | "setUpstreamResolver" | "setRecoveryTimeResolver"
  >;
  healthCheckClient: HealthCheckClient;
  dependencyClient: Pick<InferClient<typeof DependencyApi>, "listSystemDependencies">;
}): void {
  engine.setHealthReader((systemId) =>
    healthCheckClient.getSystemHealthStatus({ systemId }),
  );
  engine.setUpstreamResolver(async (systemId) => {
    const { dependencies } = await dependencyClient.listSystemDependencies({
      systemId,
      direction: "upstream",
    });
    return dependencies.map((dependency) => dependency.targetSystemId);
  });
  engine.setRecoveryTimeResolver(createRecoveryTimeResolver({ healthCheckClient }));
}
