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

/**
 * Take every check off a deleted system and announce those checks. Satellites
 * follow the announcement: the one of the deletion itself can reach them while
 * the assignments still exist.
 */
export async function removeSystemAndAnnounce({
  service,
  emitHook,
  systemId,
}: {
  service: Pick<HealthCheckService, "removeAllSystemAssociations">;
  emitHook: EmitHookFn;
  systemId: string;
}): Promise<void> {
  await service.removeAllSystemAssociations(systemId, {
    inTransaction: ({ tx, configurationIds }) =>
      announceConfigurationsUpdated({
        emitHook,
        ids: configurationIds,
        changedFields: ["assignments"],
        tx,
      }),
  });
}

/** How many ids one read of the satellites takes. */
const SATELLITE_READ_LIMIT = 1000;

/**
 * Scrub the satellites that checks still refer to although they are gone: a
 * version before 1.0 left the last satellite of an assignment in place, and a
 * check that runs only there then runs nowhere. A failed read of the
 * satellites throws and changes nothing.
 */
export async function scrubMissingSatellites({
  service,
  emitHook,
  readSatellites,
}: {
  service: Pick<
    HealthCheckService,
    "getReferencedSatelliteIds" | "scrubSatelliteFromAssociations"
  >;
  emitHook: EmitHookFn;
  /** Returns the given satellites that exist. */
  readSatellites: (
    satelliteIds: string[],
  ) => Promise<ReadonlyArray<{ id: string }>>;
}): Promise<string[]> {
  const referenced = await service.getReferencedSatelliteIds();
  const existing = new Set<string>();
  for (let at = 0; at < referenced.length; at += SATELLITE_READ_LIMIT) {
    const ids = referenced.slice(at, at + SATELLITE_READ_LIMIT);
    for (const { id } of await readSatellites(ids)) existing.add(id);
  }
  const missing = referenced.filter((id) => !existing.has(id));
  for (const satelliteId of missing) {
    await scrubSatelliteAndAnnounce({ service, emitHook, satelliteId });
  }
  return missing;
}
