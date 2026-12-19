import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";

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
