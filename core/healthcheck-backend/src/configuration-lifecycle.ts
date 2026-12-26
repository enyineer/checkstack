import {
  emitResourceLifecycle,
  type EmitHookFn,
  type OutboxExecutor,
} from "@checkstack/backend-api";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import type { HealthCheckService } from "./service";

/**
 * Announce `core.resource.updated` for health-check configurations changed
 * OUTSIDE the mutation path (a boot-time secrets backfill, a satellite removal
 * that rewrote assignments). Empty `ids` announces nothing. Pass the `tx` of
 * the write transaction so the event commits or rolls back WITH the write.
 */
export async function announceConfigurationsUpdated({
  emitHook,
  ids,
  changedFields,
  tx,
}: {
  emitHook: EmitHookFn;
  ids: readonly string[];
  changedFields: readonly string[];
  tx: OutboxExecutor;
}): Promise<void> {
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: healthCheckResourceTypes.configuration,
    ids,
    changedFields,
    tx,
  });
}

/**
 * Scrub a removed satellite from every configuration and assignment, then
 * announce the configurations whose check-level defaults, and those whose
 * assignments, were rewritten.
 */
export async function scrubSatelliteAndAnnounce({
  service,
  emitHook,
  satelliteId,
}: {
  service: Pick<HealthCheckService, "scrubSatelliteFromAssociations">;
  emitHook: EmitHookFn;
  satelliteId: string;
}): Promise<void> {
  // The announcements are recorded inside the scrub's own transaction, so a
  // rewrite and its events commit (or roll back) together.
  await service.scrubSatelliteFromAssociations(satelliteId, {
    inTransaction: async ({
      tx,
      defaultsConfigurationIds,
      assignmentConfigurationIds,
    }) => {
      await announceConfigurationsUpdated({
        emitHook,
        ids: defaultsConfigurationIds,
        changedFields: ["assignmentDefaults"],
        tx,
      });
      await announceConfigurationsUpdated({
        emitHook,
        ids: assignmentConfigurationIds,
        changedFields: ["assignments"],
        tx,
      });
    },
  });
}
