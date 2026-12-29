import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";

/**
 * Reaction to `coreHooks.resourceDeleted`: a deleted health check takes its
 * anomalies, baselines and detection settings with it. Any other resource type
 * is ignored. Idempotent: a repeated delivery finds nothing left to remove.
 */
export function createCheckDeletedListener({
  removeAnomalies,
  removeCheckData,
  invalidateBaselines,
}: {
  removeAnomalies: (args: { configurationId: string }) => Promise<void>;
  removeCheckData: (args: { configurationId: string }) => Promise<void>;
  invalidateBaselines: () => Promise<unknown>;
}): (payload: { resourceType: string; ids: string[] }) => Promise<void> {
  return async ({ resourceType, ids }) => {
    if (resourceType !== healthCheckResourceTypes.configuration) return;
    for (const configurationId of ids) {
      await removeAnomalies({ configurationId });
      await removeCheckData({ configurationId });
    }
    await invalidateBaselines();
  };
}
