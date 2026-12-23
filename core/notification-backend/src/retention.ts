import type { SafeDatabase, SettingsService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { retentionSettings } from "@checkstack/notification-common";
import { purgeOldNotifications } from "./service";
import type * as schema from "./schema";

/**
 * The body of the daily retention job: read the retention settings and purge
 * expired notifications when enabled. Returns the number of rows deleted.
 */
export async function runRetentionPurge({
  db,
  settings,
  logger,
  now,
}: {
  db: SafeDatabase<typeof schema>;
  settings: Pick<SettingsService, "get">;
  logger: Pick<Logger, "info">;
  now?: Date;
}): Promise<number> {
  const { enabled, retentionDays } = await settings.get(retentionSettings);
  const purged = await purgeOldNotifications({
    db,
    enabled,
    retentionDays,
    now,
  });
  if (purged > 0) {
    logger.info(
      `retention purged ${purged} notification(s) older than ${retentionDays} day(s)`,
    );
  }
  return purged;
}
