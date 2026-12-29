import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { TELEMETRY_SOURCE_FAILING_THRESHOLD } from "@checkstack/telemetry-common";
import type { TelemetrySourceHealthEvent } from "../problems";
import type * as schema from "../schema";
import { telemetrySources } from "../schema";

/** What a source says once the satellite it ran from is gone. */
export const SATELLITE_REMOVED_ERROR =
  "The satellite this source ran from was deleted. Choose where it runs now.";

/**
 * Nothing else would notice: only its satellite ran such a source, so no run can
 * fail. It is not moved to the server, which may not reach the target at all.
 * It counts as failing at once, and the first run from another place ends that.
 */
export function createSatelliteRemovedHandler({
  db,
  reportHealth,
  logger,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  reportHealth: (event: TelemetrySourceHealthEvent) => Promise<void>;
  logger: Pick<Logger, "info">;
  now?: () => Date;
}): (input: { satelliteId: string }) => Promise<void> {
  return async ({ satelliteId }) => {
    const stopped = await db
      .update(telemetrySources)
      .set({
        lastError: SATELLITE_REMOVED_ERROR,
        consecutiveFailures: sql`greatest(${telemetrySources.consecutiveFailures}, ${TELEMETRY_SOURCE_FAILING_THRESHOLD}::int)`,
        updatedAt: now(),
      })
      .where(eq(telemetrySources.satelliteId, satelliteId))
      .returning({
        id: telemetrySources.id,
        enabled: telemetrySources.enabled,
        consecutiveFailures: telemetrySources.consecutiveFailures,
      });
    for (const { id, enabled, consecutiveFailures } of stopped) {
      // A source that is off is no problem now. Its row says so once it is on.
      if (!enabled) continue;
      await reportHealth({
        sourceId: id,
        condition: "failing",
        consecutiveFailures,
        error: SATELLITE_REMOVED_ERROR,
      });
    }
    if (stopped.length > 0) {
      logger.info(
        `telemetry: ${stopped.length} source(s) stopped with deleted satellite ${satelliteId}`,
      );
    }
  };
}

/**
 * Boot step: the same for satellites deleted by a release that did not do it, so
 * their sources do not keep the last good state for ever. A failed satellite list
 * throws: it says nothing about which satellites are gone.
 */
export async function markSourcesOfMissingSatellites({
  db,
  listSatelliteIds,
  satelliteRemoved,
}: {
  db: SafeDatabase<typeof schema>;
  listSatelliteIds: () => Promise<string[]>;
  satelliteRemoved: (input: { satelliteId: string }) => Promise<void>;
}): Promise<void> {
  // The sources first: a satellite they name now is in a list read afterwards.
  const rows = await db
    .selectDistinct({ satelliteId: telemetrySources.satelliteId })
    .from(telemetrySources)
    .where(
      and(
        isNotNull(telemetrySources.satelliteId),
        or(
          isNull(telemetrySources.lastError),
          ne(telemetrySources.lastError, SATELLITE_REMOVED_ERROR),
        ),
      ),
    );
  if (rows.length === 0) return;
  const existing = new Set(await listSatelliteIds());
  for (const { satelliteId } of rows) {
    if (satelliteId !== null && !existing.has(satelliteId)) {
      await satelliteRemoved({ satelliteId });
    }
  }
}
