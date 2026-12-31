import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import type { InferClient, Logger } from "@checkstack/common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import type { SloCache } from "./cache";
import type { SloCheckNames } from "./slo-engine";

/** The ids of the health checks assigned to one system. */
export type ListAssignedCheckIds = (args: { systemId: string }) => Promise<string[]>;

/**
 * An SLO that measures one health check must measure a check assigned to its
 * system: any other check's runs say nothing about that system, so the
 * objective would silently track the wrong thing. The editor's picker only
 * offers assigned checks (`within: "systemId"`); this rejects the rest (API,
 * AI tools, GitOps) with a message naming the fix.
 */
export async function assertHealthCheckOnSystem({
  systemId,
  healthCheckConfigurationId,
  listAssignedCheckIds,
}: {
  systemId: string;
  healthCheckConfigurationId: string | null | undefined;
  listAssignedCheckIds: ListAssignedCheckIds;
}): Promise<void> {
  if (!healthCheckConfigurationId) return;
  const assigned = await listAssignedCheckIds({ systemId });
  if (assigned.includes(healthCheckConfigurationId)) return;
  throw new ORPCError("BAD_REQUEST", {
    message:
      "The health check is not assigned to this system. Pick one of the system's assigned checks, or leave the health check empty to measure the system's overall availability.",
  });
}

/** {@link ListAssignedCheckIds} over the health check plugin's API (service call). */
export function assignedChecksFromHealthCheckApi({
  rpcClient,
}: {
  rpcClient: RpcClient;
}): ListAssignedCheckIds {
  return async ({ systemId }) => {
    const assignments = await rpcClient
      .forPlugin(HealthCheckApi)
      .getSystemAssociations({ systemId });
    return assignments.map((assignment) => assignment.configurationId);
  };
}

/** Whether a health check still exists. Throws when that cannot be read. */
export type HealthCheckExists = (args: { id: string }) => Promise<boolean>;

/** {@link HealthCheckExists} over the health check plugin's API (service call). */
export function healthCheckExistsFromApi({
  rpcClient,
}: {
  rpcClient: RpcClient;
}): HealthCheckExists {
  return async ({ id }) =>
    (await rpcClient.forPlugin(HealthCheckApi).getConfiguration({ id })) !== null;
}

/**
 * The names of a system's health checks by id, for the SLOs that measure one of
 * them. A failed read gives no names (the SLO then says "one check"): a status
 * never breaks because a name is missing.
 */
export function checkNamesFromHealthCheckApi({
  healthCheckClient,
  cache,
  logger,
}: {
  healthCheckClient: Pick<InferClient<typeof HealthCheckApi>, "getSystemAssociations">;
  cache: Pick<SloCache, "wrapCheckNames">;
  logger: Pick<Logger, "warn">;
}): SloCheckNames {
  return async ({ systemId }) => {
    try {
      return await cache.wrapCheckNames(systemId, async () => {
        const assignments = await healthCheckClient.getSystemAssociations({ systemId });
        return Object.fromEntries(
          assignments.map((assignment) => [
            assignment.configurationId,
            assignment.configurationName,
          ]),
        );
      });
    } catch (error) {
      logger.warn(`SLO: failed to read the health check names of system ${systemId}`, { error });
      return {};
    }
  };
}
